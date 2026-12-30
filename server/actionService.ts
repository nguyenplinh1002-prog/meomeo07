import type { Sql } from 'postgres';
import {
  createInitialPersonalities,
  createInitialPlayerRecord,
  evaluateGameAction,
  normalizeDailyCounts,
  SYNC_ACTIVITY_ID,
  toPublicPlayerState,
  type EvaluateGameActionOptions,
} from '../src/shared/rules/actionRules.ts';
import type {
  ActionRequestPayload,
  ActionResponse,
  ActionSuccessResponse,
  HiddenPersonalitiesMap,
  PlayerRecord,
} from '../src/shared/rules/actionTypes.ts';
import type { BranchId } from '../src/shared/rules/configTypes.ts';
import {
  createEmptyCareerProgress,
  normalizeCareerProgress,
} from '../src/shared/rules/dailyLoopRules.ts';

export interface TransactionalActionStore {
  withLockedPlayer<T>(
    userId: string,
    initialRecord: PlayerRecord,
    fn: (tx: LockedPlayerTx) => Promise<T>,
  ): Promise<T>;
}

export interface LockedPlayerTx {
  readonly player: PlayerRecord;
  findActivityLogSnapshot(idempotencyKey: string): Promise<ActionSuccessResponse | null>;
  updatePlayer(nextPlayer: PlayerRecord, nowIso: string): Promise<void>;
  insertActivityLog(params: {
    idempotencyKey: string;
    activityId: string;
    skillId: string | null;
    choiceId: string | null;
    scorePercent: number | null;
    apDelta: number;
    cashDelta: number;
    stressDelta: number;
    resultSnapshot: ActionSuccessResponse;
  }): Promise<number>;
  insertFinanceLedger(params: {
    activityLogId: number;
    activityId: string;
    cashDelta: number;
    balanceBefore: number;
    balanceAfter: number;
  }): Promise<void>;
}

class ActionRejectionError extends Error {
  readonly status: number;
  readonly reason: string;

  constructor(status: number, reason: string) {
    super(reason);
    this.status = status;
    this.reason = reason;
  }
}

export interface ActionHttpResult {
  status: number;
  body: ActionResponse;
}

/**
 * Executes a single player action atomically inside a locked transaction (steps 2–6):
 * 1. (Already verified userId from access token before entering)
 * 2. INSERT ... ON CONFLICT DO NOTHING, then SELECT ... FOR UPDATE; check ActivityLog idempotencyKey
 * 3. Lazy catch-up AP, daily limits, and 00:00 Asia/Ho_Chi_Minh Stress decay
 * 4. Validate AP, Cash, daily limits, unlocks (JSON), and Stress locks (lockStressAtLeast)
 * 5. Calculate outcome with pure shared rules
 * 6. Persist player, ActivityLog (non-SYNC), and FinanceLedger (if cashDelta !== 0)
 */
export async function executeActionWithStore(
  store: TransactionalActionStore,
  userId: string,
  rawPayload: unknown,
  nowMs: number,
  options: EvaluateGameActionOptions = {},
): Promise<ActionHttpResult> {
  if (!rawPayload || typeof rawPayload !== 'object' || Array.isArray(rawPayload)) {
    return {
      status: 400,
      body: {
        ok: false,
        reason: 'Dữ liệu gửi lên không đúng định dạng JSON.',
        serverTime: new Date(nowMs).toISOString(),
      },
    };
  }

  const payload = rawPayload as ActionRequestPayload;
  const activityId = typeof payload.activityId === 'string' ? payload.activityId.trim() : '';
  const idempotencyKey =
    typeof payload.idempotencyKey === 'string' ? payload.idempotencyKey.trim() : '';

  if (!activityId) {
    return {
      status: 400,
      body: {
        ok: false,
        reason: 'Thiếu mã hành động (activityId).',
        serverTime: new Date(nowMs).toISOString(),
      },
    };
  }

  if (activityId !== SYNC_ACTIVITY_ID && (!idempotencyKey || idempotencyKey.length > 128)) {
    return {
      status: 400,
      body: {
        ok: false,
        reason: 'Thiếu mã chống trùng lặp (idempotencyKey) hợp lệ.',
        serverTime: new Date(nowMs).toISOString(),
      },
    };
  }

  const serverTimeIso = new Date(nowMs).toISOString();
  const initialRecord = createInitialPlayerRecord(userId, nowMs);

  try {
    const result = await store.withLockedPlayer(userId, initialRecord, async (tx) => {
      // Step 2: Check idempotencyKey for non-SYNC actions
      if (activityId !== SYNC_ACTIVITY_ID) {
        const existingSnapshot = await tx.findActivityLogSnapshot(idempotencyKey);
        if (existingSnapshot) {
          return {
            ...existingSnapshot,
            outcome: {
              ...existingSnapshot.outcome,
              replayed: true,
            },
          } satisfies ActionSuccessResponse;
        }
      }

      // Steps 3–5: Lazy catch-up + validation + pure calculation
      const evaluation = evaluateGameAction(tx.player, payload, nowMs, options);
      if (!evaluation.ok) {
        throw new ActionRejectionError(evaluation.status, evaluation.reason);
      }

      const publicPlayer = toPublicPlayerState(evaluation.nextPlayer);
      const responseSnapshot: ActionSuccessResponse = {
        ok: true,
        serverTime: serverTimeIso,
        player: publicPlayer,
        outcome: evaluation.outcome,
      };

      // Step 6: Persist player (+ ActivityLog for non-SYNC, + FinanceLedger if Cash changed)
      await tx.updatePlayer(evaluation.nextPlayer, serverTimeIso);

      if (evaluation.writeActivityLog) {
        const activityLogId = await tx.insertActivityLog({
          idempotencyKey,
          activityId,
          skillId: typeof payload.skillId === 'string' ? payload.skillId.trim() || null : null,
          choiceId: typeof payload.choiceId === 'string' ? payload.choiceId.trim() || null : null,
          scorePercent:
            typeof payload.scorePercent === 'number' && Number.isFinite(payload.scorePercent)
              ? payload.scorePercent
              : null,
          apDelta: evaluation.apDelta,
          cashDelta: evaluation.cashDelta,
          stressDelta: evaluation.stressDelta,
          resultSnapshot: responseSnapshot,
        });

        if (evaluation.cashDelta !== 0) {
          const balanceAfter = evaluation.nextPlayer.cash;
          const balanceBefore = balanceAfter - evaluation.cashDelta;
          await tx.insertFinanceLedger({
            activityLogId,
            activityId,
            cashDelta: evaluation.cashDelta,
            balanceBefore,
            balanceAfter,
          });
        }
      }

      return responseSnapshot;
    });

    return {
      status: 200,
      body: result,
    };
  } catch (error) {
    if (error instanceof ActionRejectionError) {
      return {
        status: error.status,
        body: {
          ok: false,
          reason: error.reason,
          serverTime: serverTimeIso,
        },
      };
    }
    throw error;
  }
}

interface PlayerDbRow {
  id: string;
  branch: string | null;
  ap: number;
  ap_updated_at: Date | string;
  cash: number;
  stress: number;
  career_rank: number;
  prologue_done: boolean;
  chapter_done: number;
  pnp: number | string;
  followers: number | string;
  popularity: number | string;
  portfolio_done: boolean;
  career_progress: unknown;
  skills: Record<string, number> | string;
  adr: number | string;
  daily_date: string;
  daily_counts: unknown;
  personalities: Record<string, number> | string;
}

function parseJsonObject<T>(value: unknown, fallback: T): T {
  if (typeof value === 'string') {
    try {
      return JSON.parse(value) as T;
    } catch {
      return fallback;
    }
  }
  if (value && typeof value === 'object') {
    return value as T;
  }
  return fallback;
}

function mapDbRowToPlayerRecord(row: PlayerDbRow): PlayerRecord {
  const defaultPersonalities = createInitialPersonalities();
  const parsedPersonalities = parseJsonObject<Partial<HiddenPersonalitiesMap>>(
    row.personalities,
    defaultPersonalities,
  );
  const personalities: HiddenPersonalitiesMap = {
    disciplined: Number(parsedPersonalities.disciplined ?? defaultPersonalities.disciplined),
    introverted: Number(parsedPersonalities.introverted ?? defaultPersonalities.introverted),
    ambitious: Number(parsedPersonalities.ambitious ?? defaultPersonalities.ambitious),
    warm: Number(parsedPersonalities.warm ?? defaultPersonalities.warm),
    perfectionist: Number(parsedPersonalities.perfectionist ?? defaultPersonalities.perfectionist),
    bold: Number(parsedPersonalities.bold ?? defaultPersonalities.bold),
    pragmatic: Number(parsedPersonalities.pragmatic ?? defaultPersonalities.pragmatic),
  };

  const rawSkills = parseJsonObject<Record<string, unknown>>(row.skills, {});
  const skills: Record<string, number> = {};
  for (const [k, v] of Object.entries(rawSkills)) {
    const num = Number(v);
    if (Number.isFinite(num)) {
      skills[k] = num;
    }
  }

  const rawDailyCounts = parseJsonObject<unknown>(row.daily_counts, {
    activities: {},
    skills: {},
  });

  const apUpdatedAtMs =
    row.ap_updated_at instanceof Date
      ? row.ap_updated_at.getTime()
      : Date.parse(String(row.ap_updated_at));

  const branch: BranchId | null =
    row.branch === 'solo' || row.branch === 'actor' ? row.branch : null;

  const rawCareerProgress = parseJsonObject<unknown>(
    row.career_progress,
    createEmptyCareerProgress(),
  );

  return {
    id: String(row.id),
    branch,
    ap: Number(row.ap),
    apUpdatedAtMs: Number.isFinite(apUpdatedAtMs) ? apUpdatedAtMs : Date.now(),
    cash: Number(row.cash),
    stress: Number(row.stress),
    careerRank: Number(row.career_rank),
    prologueDone: Boolean(row.prologue_done),
    chapterDone: Number(row.chapter_done),
    pnp: Number.isFinite(Number(row.pnp)) ? Number(row.pnp) : 0,
    followers: Number.isFinite(Number(row.followers)) ? Number(row.followers) : 0,
    popularity: Number.isFinite(Number(row.popularity)) ? Number(row.popularity) : 0,
    portfolioDone: Boolean(row.portfolio_done),
    careerProgress: normalizeCareerProgress(rawCareerProgress),
    skills,
    adr: Number(row.adr),
    dailyDate: String(row.daily_date),
    dailyCounts: normalizeDailyCounts(rawDailyCounts),
    personalities,
  };
}

let ensuredDailyLoopSchemaPromise: Promise<void> | null = null;

/**
 * Checks once per server process whether the columns from
 * supabase/migrations/0003_daily_loop_progress.sql exist on public.players.
 * If missing, applies the exact idempotent ADD COLUMN IF NOT EXISTS statement.
 */
async function ensureDailyLoopColumns(sql: Sql): Promise<void> {
  if (!ensuredDailyLoopSchemaPromise) {
    ensuredDailyLoopSchemaPromise = (async () => {
      const existing = await sql<Array<{ column_name: string }>>`
        select column_name
        from information_schema.columns
        where table_schema = 'public'
          and table_name = 'players'
          and column_name in (
            'pnp',
            'followers',
            'popularity',
            'portfolio_done',
            'career_progress'
          )
      `;
      if (existing.length >= 5) {
        return;
      }

      await sql`
        alter table public.players
          add column if not exists pnp integer not null default 0 check (pnp >= 0),
          add column if not exists followers integer not null default 0 check (followers >= 0),
          add column if not exists popularity numeric(8, 1) not null default 0.0 check (popularity >= 0),
          add column if not exists portfolio_done boolean not null default false,
          add column if not exists career_progress jsonb not null default '{"rqTrainCount":0,"rqJobCount":0,"rqPostPracticeCount":0,"gigsDone":0}'::jsonb
      `;
      await sql`alter table public.players enable row level security`;
    })().catch((err) => {
      ensuredDailyLoopSchemaPromise = null;
      throw err;
    });
  }
  return ensuredDailyLoopSchemaPromise;
}

/**
 * Postgres-backed transactional store using BEGIN ... COMMIT +
 * INSERT ... ON CONFLICT DO NOTHING + SELECT ... FOR UPDATE.
 */
export function createPostgresActionStore(sql: Sql): TransactionalActionStore {
  return {
    async withLockedPlayer<T>(
      userId: string,
      initialRecord: PlayerRecord,
      fn: (tx: LockedPlayerTx) => Promise<T>,
    ): Promise<T> {
      await ensureDailyLoopColumns(sql);

      return sql.begin(async (txSql) => {
        const tx = txSql as unknown as Sql;
        const apUpdatedAtIso = new Date(initialRecord.apUpdatedAtMs).toISOString();

        // First-login race-safe upsert: INSERT ... ON CONFLICT DO NOTHING before SELECT ... FOR UPDATE
        await tx`
          insert into public.players (
            id,
            branch,
            ap,
            ap_updated_at,
            cash,
            stress,
            career_rank,
            prologue_done,
            chapter_done,
            pnp,
            followers,
            popularity,
            portfolio_done,
            career_progress,
            skills,
            adr,
            daily_date,
            daily_counts,
            personalities
          )
          values (
            ${userId}::uuid,
            ${initialRecord.branch},
            ${initialRecord.ap},
            ${apUpdatedAtIso}::timestamptz,
            ${initialRecord.cash},
            ${initialRecord.stress},
            ${initialRecord.careerRank},
            ${initialRecord.prologueDone},
            ${initialRecord.chapterDone},
            ${initialRecord.pnp},
            ${initialRecord.followers},
            ${initialRecord.popularity},
            ${initialRecord.portfolioDone},
            ${JSON.stringify(initialRecord.careerProgress)}::jsonb,
            ${JSON.stringify(initialRecord.skills)}::jsonb,
            ${initialRecord.adr},
            ${initialRecord.dailyDate},
            ${JSON.stringify(initialRecord.dailyCounts)}::jsonb,
            ${JSON.stringify(initialRecord.personalities)}::jsonb
          )
          on conflict (id) do nothing
        `;

        const rows = await tx<PlayerDbRow[]>`
          select
            id,
            branch,
            ap,
            ap_updated_at,
            cash,
            stress,
            career_rank,
            prologue_done,
            chapter_done,
            pnp,
            followers,
            popularity,
            portfolio_done,
            career_progress,
            skills,
            adr,
            daily_date,
            daily_counts,
            personalities
          from public.players
          where id = ${userId}::uuid
          for update
        `;

        if (rows.length === 0) {
          throw new ActionRejectionError(500, 'Không thể khởi tạo hoặc khóa hồ sơ nhân vật.');
        }

        const lockedPlayer = mapDbRowToPlayerRecord(rows[0]);

        const lockedTx: LockedPlayerTx = {
          player: lockedPlayer,

          async findActivityLogSnapshot(idempotencyKey: string) {
            const logRows = await tx<Array<{ result_snapshot: unknown }>>`
              select result_snapshot
              from public.activity_logs
              where player_id = ${userId}::uuid
                and idempotency_key = ${idempotencyKey}
              limit 1
            `;
            if (logRows.length === 0) {
              return null;
            }
            return parseJsonObject<ActionSuccessResponse | null>(
              logRows[0].result_snapshot,
              null,
            );
          },

          async updatePlayer(nextPlayer: PlayerRecord, nowIso: string) {
            const nextApUpdatedIso = new Date(nextPlayer.apUpdatedAtMs).toISOString();
            await tx`
              update public.players
              set
                branch = ${nextPlayer.branch},
                ap = ${nextPlayer.ap},
                ap_updated_at = ${nextApUpdatedIso}::timestamptz,
                cash = ${nextPlayer.cash},
                stress = ${nextPlayer.stress},
                career_rank = ${nextPlayer.careerRank},
                prologue_done = ${nextPlayer.prologueDone},
                chapter_done = ${nextPlayer.chapterDone},
                pnp = ${nextPlayer.pnp},
                followers = ${nextPlayer.followers},
                popularity = ${nextPlayer.popularity},
                portfolio_done = ${nextPlayer.portfolioDone},
                career_progress = ${JSON.stringify(nextPlayer.careerProgress)}::jsonb,
                skills = ${JSON.stringify(nextPlayer.skills)}::jsonb,
                adr = ${nextPlayer.adr},
                daily_date = ${nextPlayer.dailyDate},
                daily_counts = ${JSON.stringify(nextPlayer.dailyCounts)}::jsonb,
                personalities = ${JSON.stringify(nextPlayer.personalities)}::jsonb,
                updated_at = ${nowIso}::timestamptz
              where id = ${userId}::uuid
            `;
          },

          async insertActivityLog(params) {
            const inserted = await tx<Array<{ id: string | number }>>`
              insert into public.activity_logs (
                player_id,
                idempotency_key,
                activity_id,
                skill_id,
                choice_id,
                score_percent,
                ap_delta,
                cash_delta,
                stress_delta,
                result_snapshot
              )
              values (
                ${userId}::uuid,
                ${params.idempotencyKey},
                ${params.activityId},
                ${params.skillId},
                ${params.choiceId},
                ${params.scorePercent},
                ${params.apDelta},
                ${params.cashDelta},
                ${params.stressDelta},
                ${JSON.stringify(params.resultSnapshot)}::jsonb
              )
              returning id
            `;
            return Number(inserted[0].id);
          },

          async insertFinanceLedger(params) {
            await tx`
              insert into public.finance_ledger (
                player_id,
                activity_log_id,
                activity_id,
                cash_delta,
                balance_before,
                balance_after
              )
              values (
                ${userId}::uuid,
                ${params.activityLogId},
                ${params.activityId},
                ${params.cashDelta},
                ${params.balanceBefore},
                ${params.balanceAfter}
              )
            `;
          },
        };

        return fn(lockedTx);
      }) as Promise<T>;
    },
  };
}
