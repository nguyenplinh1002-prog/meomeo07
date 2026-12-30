import type {
  ConfigFileName,
  ConfigValidationIssue,
  GameConfigBundle,
} from './configTypes';

export class ConfigValidationError extends Error {
  readonly issues: readonly ConfigValidationIssue[];

  constructor(issues: readonly ConfigValidationIssue[]) {
    const lines = issues.map(
      (issue) => `[${issue.file}] ${issue.row} -> ${issue.field}: ${issue.message}`,
    );
    super(
      `Lỗi dữ liệu cấu hình SPOTLIGHT (${issues.length} lỗi):\n${lines.join('\n')}`,
    );
    this.name = 'ConfigValidationError';
    this.issues = issues;
  }
}

type UnknownRecord = Record<string, unknown>;

function isRecord(value: unknown): value is UnknownRecord {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

class ValidationContext {
  readonly issues: ConfigValidationIssue[] = [];

  add(file: ConfigFileName, row: string, field: string, message: string): void {
    this.issues.push({ file, row, field, message });
  }

  requireObject(
    file: ConfigFileName,
    row: string,
    field: string,
    value: unknown,
  ): value is UnknownRecord {
    if (value === undefined) {
      this.add(file, row, field, 'Thiếu trường bắt buộc (cần object)');
      return false;
    }
    if (!isRecord(value)) {
      this.add(file, row, field, `Sai kiểu (cần object, nhận ${typeof value})`);
      return false;
    }
    return true;
  }

  requireArray(
    file: ConfigFileName,
    row: string,
    field: string,
    value: unknown,
  ): value is unknown[] {
    if (value === undefined) {
      this.add(file, row, field, 'Thiếu trường bắt buộc (cần array)');
      return false;
    }
    if (!Array.isArray(value)) {
      this.add(file, row, field, `Sai kiểu (cần array, nhận ${typeof value})`);
      return false;
    }
    return true;
  }

  requireString(
    file: ConfigFileName,
    row: string,
    field: string,
    value: unknown,
    allowEmpty = false,
  ): value is string {
    if (value === undefined) {
      this.add(file, row, field, 'Thiếu trường bắt buộc (cần string)');
      return false;
    }
    if (typeof value !== 'string') {
      this.add(file, row, field, `Sai kiểu (cần string, nhận ${typeof value})`);
      return false;
    }
    if (!allowEmpty && value.trim().length === 0) {
      this.add(file, row, field, 'Chuỗi rỗng không hợp lệ');
      return false;
    }
    return true;
  }

  requireNullableString(
    file: ConfigFileName,
    row: string,
    field: string,
    value: unknown,
  ): void {
    if (value === undefined) {
      this.add(file, row, field, 'Thiếu trường bắt buộc (cần string hoặc null)');
      return;
    }
    if (value !== null && typeof value !== 'string') {
      this.add(
        file,
        row,
        field,
        `Sai kiểu (cần string hoặc null, nhận ${typeof value})`,
      );
    }
  }

  requireNumber(
    file: ConfigFileName,
    row: string,
    field: string,
    value: unknown,
  ): value is number {
    if (value === undefined) {
      this.add(file, row, field, 'Thiếu trường bắt buộc (cần number)');
      return false;
    }
    if (!isFiniteNumber(value)) {
      this.add(file, row, field, `Sai kiểu (cần số hữu hạn, nhận ${String(value)})`);
      return false;
    }
    return true;
  }

  requireNullableNumber(
    file: ConfigFileName,
    row: string,
    field: string,
    value: unknown,
  ): void {
    if (value === undefined) {
      this.add(file, row, field, 'Thiếu trường bắt buộc (cần number hoặc null)');
      return;
    }
    if (value !== null && !isFiniteNumber(value)) {
      this.add(
        file,
        row,
        field,
        `Sai kiểu (cần số hữu hạn hoặc null, nhận ${String(value)})`,
      );
    }
  }

  requireBoolean(
    file: ConfigFileName,
    row: string,
    field: string,
    value: unknown,
  ): value is boolean {
    if (value === undefined) {
      this.add(file, row, field, 'Thiếu trường bắt buộc (cần boolean)');
      return false;
    }
    if (typeof value !== 'boolean') {
      this.add(file, row, field, `Sai kiểu (cần boolean, nhận ${typeof value})`);
      return false;
    }
    return true;
  }

  requireEnum(
    file: ConfigFileName,
    row: string,
    field: string,
    value: unknown,
    allowed: readonly string[],
  ): void {
    if (value === undefined) {
      this.add(file, row, field, `Thiếu trường bắt buộc (cần một trong: ${allowed.join(', ')})`);
      return;
    }
    if (typeof value !== 'string' || !allowed.includes(value)) {
      this.add(
        file,
        row,
        field,
        `Giá trị không hợp lệ "${String(value)}" (chấp nhận: ${allowed.join(', ')})`,
      );
    }
  }

  requireStringArray(
    file: ConfigFileName,
    row: string,
    field: string,
    value: unknown,
  ): value is string[] {
    if (!this.requireArray(file, row, field, value)) {
      return false;
    }
    let ok = true;
    for (let i = 0; i < value.length; i += 1) {
      if (!isNonEmptyString(value[i])) {
        this.add(file, row, `${field}[${i}]`, 'Phần tử phải là chuỗi khác rỗng');
        ok = false;
      }
    }
    return ok;
  }

  optionalStatusAndFlags(
    file: ConfigFileName,
    row: string,
    obj: UnknownRecord,
  ): void {
    if (obj.status !== undefined && obj.status !== 'tam') {
      this.add(file, row, 'status', `Giá trị status không hợp lệ "${String(obj.status)}" (chỉ hỗ trợ "tam")`);
    }
    if (obj.postMvp !== undefined && typeof obj.postMvp !== 'boolean') {
      this.add(file, row, 'postMvp', `Sai kiểu (cần boolean, nhận ${typeof obj.postMvp})`);
    }
  }

  validateUnlock(
    file: ConfigFileName,
    row: string,
    field: string,
    value: unknown,
  ): void {
    if (!this.requireObject(file, row, field, value)) {
      return;
    }
    if (value.textOnly !== undefined && typeof value.textOnly !== 'boolean') {
      this.add(file, row, `${field}.textOnly`, 'Sai kiểu (cần boolean)');
    }
    if (value.postMvp !== undefined && typeof value.postMvp !== 'boolean') {
      this.add(file, row, `${field}.postMvp`, 'Sai kiểu (cần boolean)');
    }
    if (value.careerRank !== undefined && !isFiniteNumber(value.careerRank)) {
      this.add(file, row, `${field}.careerRank`, 'Sai kiểu (cần number)');
    }
    if (value.chapterDone !== undefined && !isFiniteNumber(value.chapterDone)) {
      this.add(file, row, `${field}.chapterDone`, 'Sai kiểu (cần number)');
    }
    if (value.prologueDone !== undefined && typeof value.prologueDone !== 'boolean') {
      this.add(file, row, `${field}.prologueDone`, 'Sai kiểu (cần boolean)');
    }
    if (value.skills !== undefined) {
      if (!isRecord(value.skills)) {
        this.add(file, row, `${field}.skills`, 'Sai kiểu (cần object map skillId -> number)');
      } else {
        for (const [skillKey, minVal] of Object.entries(value.skills)) {
          if (!isFiniteNumber(minVal)) {
            this.add(file, row, `${field}.skills.${skillKey}`, 'Sai kiểu (cần number)');
          }
        }
      }
    }
  }
}

function formatRowLabel(
  section: string,
  index: number,
  obj: unknown,
  keyField: 'id' | 'rank' | 'level' | 'name' = 'id',
): string {
  if (!isRecord(obj)) {
    return `${section}[${index}]`;
  }
  const keyVal = obj[keyField];
  const nameVal = keyField !== 'name' ? obj.name : undefined;
  const parts: string[] = [];
  if (keyVal !== undefined && keyVal !== null) {
    parts.push(`${keyField}=${JSON.stringify(keyVal)}`);
  }
  if (typeof nameVal === 'string' && nameVal.length > 0) {
    parts.push(`name=${JSON.stringify(nameVal)}`);
  }
  return parts.length > 0 ? `${section}[${index}] (${parts.join(', ')})` : `${section}[${index}]`;
}

function validateMeta(ctx: ValidationContext, file: ConfigFileName, root: unknown): root is UnknownRecord {
  if (!ctx.requireObject(file, '(root)', '(root)', root)) {
    return false;
  }
  if (ctx.requireObject(file, '_meta', '_meta', root._meta)) {
    ctx.requireString(file, '_meta', 'source', root._meta.source);
    ctx.requireStringArray(file, '_meta', 'tabs', root._meta.tabs);
    ctx.requireString(file, '_meta', 'note', root._meta.note);
  }
  return true;
}

function trackDuplicateKey(
  ctx: ValidationContext,
  file: ConfigFileName,
  row: string,
  field: string,
  key: string | number,
  seen: Map<string | number, string>,
): void {
  const existing = seen.get(key);
  if (existing !== undefined) {
    ctx.add(file, row, field, `Trùng ${field} "${String(key)}" (đã xuất hiện ở ${existing})`);
  } else {
    seen.set(key, row);
  }
}

function validateBalanceFactors(ctx: ValidationContext, raw: unknown): void {
  const file: ConfigFileName = 'config_balance_factors.json';
  if (!validateMeta(ctx, file, raw)) return;

  if (ctx.requireObject(file, 'resources', 'resources', raw.resources)) {
    const numFields = [
      'apInitial',
      'apMax',
      'apRegenPerRealDay',
      'apDailyQuestMax',
      'apMaxPerRealDay',
      'cashInitial',
      'stressInitial',
      'stressDailyDecay',
      'stressReductionCap',
      'apRegenMinutesPerPoint',
      'stressMin',
      'stressMax',
    ];
    for (const f of numFields) {
      ctx.requireNumber(file, 'resources', f, raw.resources[f]);
    }
  }

  if (ctx.requireArray(file, 'stressLevels', 'stressLevels', raw.stressLevels)) {
    const seenLabels = new Map<string | number, string>();
    raw.stressLevels.forEach((item, idx) => {
      const row = formatRowLabel('stressLevels', idx, item, 'name');
      if (!ctx.requireObject(file, row, 'entry', item)) return;
      ctx.requireNumber(file, row, 'min', item.min);
      ctx.requireNumber(file, row, 'max', item.max);
      if (ctx.requireString(file, row, 'label', item.label)) {
        trackDuplicateKey(ctx, file, row, 'label', item.label, seenLabels);
      }
      ctx.requireNumber(file, row, 'C', item.C);
      ctx.requireStringArray(file, row, 'locksGroups', item.locksGroups);
      ctx.requireString(file, row, 'locksText', item.locksText);
    });
  }

  if (ctx.requireObject(file, 'stressLockGroups', 'stressLockGroups', raw.stressLockGroups)) {
    ctx.requireStringArray(file, 'stressLockGroups', 'training_intensive', raw.stressLockGroups.training_intensive);
    ctx.requireString(file, 'stressLockGroups', 'training', raw.stressLockGroups.training);
    ctx.requireString(file, 'stressLockGroups', 'economy', raw.stressLockGroups.economy);
    ctx.requireString(file, 'stressLockGroups', 'career', raw.stressLockGroups.career);
  }

  if (ctx.requireArray(file, 'repeatFactorR', 'repeatFactorR', raw.repeatFactorR)) {
    raw.repeatFactorR.forEach((item, idx) => {
      const row = `repeatFactorR[${idx}]`;
      if (!ctx.requireObject(file, row, 'entry', item)) return;
      ctx.requireNumber(file, row, 'fromSession', item.fromSession);
      ctx.requireNullableNumber(file, row, 'toSession', item.toSession);
      ctx.requireNumber(file, row, 'R', item.R);
    });
  }

  if (ctx.requireArray(file, 'executionE', 'executionE', raw.executionE)) {
    const seenRanks = new Map<string | number, string>();
    raw.executionE.forEach((item, idx) => {
      const row = `executionE[${idx}] (rank=${isRecord(item) ? JSON.stringify(item.rank) : '?'})`;
      if (!ctx.requireObject(file, row, 'entry', item)) return;
      ctx.requireEnum(file, row, 'rank', item.rank, ['C', 'B', 'A', 'S']);
      if (typeof item.rank === 'string') {
        trackDuplicateKey(ctx, file, row, 'rank', item.rank, seenRanks);
      }
      ctx.requireNumber(file, row, 'minP', item.minP);
      ctx.requireNumber(file, row, 'E', item.E);
      ctx.requireNumber(file, row, 'stressBonus', item.stressBonus);
      ctx.requireNumber(file, row, 'eventRate', item.eventRate);
    });
  }

  if (ctx.requireObject(file, 'quickPractice', 'quickPractice', raw.quickPractice)) {
    ctx.requireEnum(file, 'quickPractice', 'rank', raw.quickPractice.rank, ['C', 'B', 'A', 'S']);
    ctx.requireNumber(file, 'quickPractice', 'unlockAfterSRanks', raw.quickPractice.unlockAfterSRanks);
    ctx.requireNumber(file, 'quickPractice', 'stressBonus', raw.quickPractice.stressBonus);
  }

  if (ctx.requireObject(file, 'diminishingD', 'diminishingD', raw.diminishingD)) {
    ctx.requireString(file, 'diminishingD', 'formula', raw.diminishingD.formula);
    ctx.requireNumber(file, 'diminishingD', 'constant', raw.diminishingD.constant);
    if (ctx.requireArray(file, 'diminishingD', 'tests', raw.diminishingD.tests)) {
      raw.diminishingD.tests.forEach((t, idx) => {
        const row = `diminishingD.tests[${idx}]`;
        if (!ctx.requireObject(file, row, 'entry', t)) return;
        ctx.requireNumber(file, row, 'skill', t.skill);
        ctx.requireNumber(file, row, 'D', t.D);
      });
    }
  }

  if (ctx.requireObject(file, 'skillGain', 'skillGain', raw.skillGain)) {
    ctx.requireString(file, 'skillGain', 'formula', raw.skillGain.formula);
    ctx.requireNumber(file, 'skillGain', 'roundTo', raw.skillGain.roundTo);
    if (ctx.requireObject(file, 'skillGain.test', 'test', raw.skillGain.test)) {
      ctx.requireNumber(file, 'skillGain.test', 'skill', raw.skillGain.test.skill);
      ctx.requireString(file, 'skillGain.test', 'venue', raw.skillGain.test.venue);
      ctx.requireNumber(file, 'skillGain.test', 'stress', raw.skillGain.test.stress);
      ctx.requireNumber(file, 'skillGain.test', 'session', raw.skillGain.test.session);
      ctx.requireEnum(file, 'skillGain.test', 'rank', raw.skillGain.test.rank, ['C', 'B', 'A', 'S']);
      ctx.requireNumber(file, 'skillGain.test', 'rawGain', raw.skillGain.test.rawGain);
    }
  }

  if (ctx.requireObject(file, 'stressGain', 'stressGain', raw.stressGain)) {
    ctx.requireString(file, 'stressGain', 'formula', raw.stressGain.formula);
    ctx.requireString(file, 'stressGain', 'note', raw.stressGain.note);
  }

  if (ctx.requireObject(file, 'dailyReset', 'dailyReset', raw.dailyReset)) {
    ctx.requireString(file, 'dailyReset', 'time', raw.dailyReset.time);
    ctx.requireString(file, 'dailyReset', 'timezone', raw.dailyReset.timezone);
  }

  if (ctx.requireArray(file, 'dailyLimits', 'dailyLimits', raw.dailyLimits)) {
    const seenIds = new Map<string | number, string>();
    raw.dailyLimits.forEach((item, idx) => {
      const row = formatRowLabel('dailyLimits', idx, item);
      if (!ctx.requireObject(file, row, 'entry', item)) return;
      if (ctx.requireString(file, row, 'id', item.id)) {
        trackDuplicateKey(ctx, file, row, 'id', item.id, seenIds);
      }
      ctx.requireString(file, row, 'name', item.name);
      ctx.requireNullableNumber(file, row, 'limit', item.limit);
      ctx.requireString(file, row, 'note', item.note);
      ctx.requireNullableString(file, row, 'period', item.period);
      ctx.optionalStatusAndFlags(file, row, item);
    });
  }

  if (ctx.requireArray(file, 'timeUnits', 'timeUnits', raw.timeUnits)) {
    const seenNames = new Map<string | number, string>();
    raw.timeUnits.forEach((item, idx) => {
      const row = formatRowLabel('timeUnits', idx, item, 'name');
      if (!ctx.requireObject(file, row, 'entry', item)) return;
      if (ctx.requireString(file, row, 'name', item.name)) {
        trackDuplicateKey(ctx, file, row, 'name', item.name, seenNames);
      }
      ctx.requireNumber(file, row, 'realDays', item.realDays);
      ctx.requireString(file, row, 'rule', item.rule);
    });
  }
}

function validateCareerRank(ctx: ValidationContext, raw: unknown): void {
  const file: ConfigFileName = 'config_career_rank.json';
  if (!validateMeta(ctx, file, raw)) return;

  ctx.requireString(file, '(root)', 'rules', raw.rules);

  if (ctx.requireArray(file, 'ranks', 'ranks', raw.ranks)) {
    const seenRanks = new Map<string | number, string>();
    raw.ranks.forEach((item, idx) => {
      const row = formatRowLabel('ranks', idx, item, 'rank');
      if (!ctx.requireObject(file, row, 'entry', item)) return;
      if (ctx.requireNumber(file, row, 'rank', item.rank)) {
        trackDuplicateKey(ctx, file, row, 'rank', item.rank, seenRanks);
      }
      ctx.requireString(file, row, 'name', item.name);
      ctx.requireNullableNumber(file, row, 'skillSumMin', item.skillSumMin);
      ctx.requireNullableNumber(file, row, 'skillLowestMin', item.skillLowestMin);
      ctx.requireString(file, row, 'milestoneText', item.milestoneText);
      if (item.reputation !== null) {
        if (ctx.requireObject(file, row, 'reputation', item.reputation)) {
          ctx.requireNumber(file, row, 'reputation.need', item.reputation.need);
          if (ctx.requireObject(file, row, 'reputation.of', item.reputation.of)) {
            ctx.requireNumber(file, row, 'reputation.of.Popularity', item.reputation.of.Popularity);
            ctx.requireNumber(
              file,
              row,
              'reputation.of.Artistic Prestige',
              item.reputation.of['Artistic Prestige'],
            );
            ctx.requireNumber(
              file,
              row,
              'reputation.of.Commercial Value',
              item.reputation.of['Commercial Value'],
            );
          }
        }
      }
      ctx.requireString(file, row, 'opensText', item.opensText);
      ctx.requireObject(file, row, 'milestone', item.milestone);
      ctx.optionalStatusAndFlags(file, row, item);
    });
  }

  if (ctx.requireArray(file, 'openingRouteQuest', 'openingRouteQuest', raw.openingRouteQuest)) {
    const seenIds = new Map<string | number, string>();
    raw.openingRouteQuest.forEach((item, idx) => {
      const row = formatRowLabel('openingRouteQuest', idx, item);
      if (!ctx.requireObject(file, row, 'entry', item)) return;
      if (ctx.requireString(file, row, 'id', item.id)) {
        trackDuplicateKey(ctx, file, row, 'id', item.id, seenIds);
      }
      ctx.requireString(file, row, 'name', item.name);
      ctx.requireNumber(file, row, 'count', item.count);
      ctx.requireString(file, row, 'note', item.note);
      ctx.requireStringArray(file, row, 'counts', item.counts);
      ctx.optionalStatusAndFlags(file, row, item);
    });
  }

  if (ctx.requireObject(file, 'debutRequirement', 'debutRequirement', raw.debutRequirement)) {
    const dr = raw.debutRequirement;
    ctx.requireNumber(file, 'debutRequirement', 'careerRank', dr.careerRank);
    ctx.requireBoolean(file, 'debutRequirement', 'portfolioRequired', dr.portfolioRequired);
    for (const branchMapField of ['mainSkillMin', 'otherBranchSkillsMin', 'profAndCharismaMin']) {
      if (ctx.requireObject(file, 'debutRequirement', branchMapField, dr[branchMapField])) {
        const bm = dr[branchMapField] as UnknownRecord;
        ctx.requireNumber(file, 'debutRequirement', `${branchMapField}.solo`, bm.solo);
        ctx.requireNumber(file, 'debutRequirement', `${branchMapField}.actor`, bm.actor);
      }
    }
    ctx.requireNumber(file, 'debutRequirement', 'stressBelowEachStep', dr.stressBelowEachStep);
    ctx.requireNumber(file, 'debutRequirement', 'timesPerCharacter', dr.timesPerCharacter);
  }
}

function validateCoreSkillsAdr(ctx: ValidationContext, raw: unknown): Set<string> {
  const file: ConfigFileName = 'config_core_skills_adr.json';
  const skillIds = new Set<string>();
  if (!validateMeta(ctx, file, raw)) return skillIds;

  if (ctx.requireArray(file, 'skills', 'skills', raw.skills)) {
    const seenIds = new Map<string | number, string>();
    raw.skills.forEach((item, idx) => {
      const row = formatRowLabel('skills', idx, item);
      if (!ctx.requireObject(file, row, 'entry', item)) return;
      if (ctx.requireString(file, row, 'id', item.id)) {
        trackDuplicateKey(ctx, file, row, 'id', item.id, seenIds);
        skillIds.add(item.id);
      }
      ctx.requireString(file, row, 'name', item.name);
      ctx.requireNumber(file, row, 'initial', item.initial);
      if (ctx.requireObject(file, row, 'adrWeight', item.adrWeight)) {
        ctx.requireNumber(file, row, 'adrWeight.solo', item.adrWeight.solo);
        ctx.requireNumber(file, row, 'adrWeight.actor', item.adrWeight.actor);
      }
      if (item.mainFor !== null && item.mainFor !== 'solo' && item.mainFor !== 'actor') {
        ctx.add(file, row, 'mainFor', 'Phải là "solo", "actor" hoặc null');
      }
      ctx.requireString(file, row, 'core', item.core);
      ctx.optionalStatusAndFlags(file, row, item);
    });
  }

  if (ctx.requireObject(file, 'adr', 'adr', raw.adr)) {
    ctx.requireString(file, 'adr', 'formula', raw.adr.formula);
    ctx.requireNumber(file, 'adr', 'multiplier', raw.adr.multiplier);
    ctx.requireNumber(file, 'adr', 'roundTo', raw.adr.roundTo);
  }

  ctx.requireNumber(file, '(root)', 'prologueTalentBonus', raw.prologueTalentBonus);

  if (ctx.requireArray(file, 'tests', 'tests', raw.tests)) {
    raw.tests.forEach((item, idx) => {
      const row = `tests[${idx}]`;
      if (!ctx.requireObject(file, row, 'entry', item)) return;
      ctx.requireString(file, row, 'case', item.case);
      ctx.requireNumber(file, row, 'adr', item.adr);
    });
  }

  return skillIds;
}

function validateDailyQuests(ctx: ValidationContext, raw: unknown): void {
  const file: ConfigFileName = 'config_daily_quests.json';
  if (!validateMeta(ctx, file, raw)) return;

  const questIds = new Set<string>();
  if (ctx.requireArray(file, 'quests', 'quests', raw.quests)) {
    const seenIds = new Map<string | number, string>();
    raw.quests.forEach((item, idx) => {
      const row = formatRowLabel('quests', idx, item);
      if (!ctx.requireObject(file, row, 'entry', item)) return;
      if (ctx.requireString(file, row, 'id', item.id)) {
        trackDuplicateKey(ctx, file, row, 'id', item.id, seenIds);
        questIds.add(item.id);
      }
      ctx.requireString(file, row, 'name', item.name);
      if (ctx.requireObject(file, row, 'goal', item.goal)) {
        ctx.requireString(file, row, 'goal.type', item.goal.type);
        ctx.requireNumber(file, row, 'goal.count', item.goal.count);
      }
      ctx.requireString(file, row, 'goalText', item.goalText);
      ctx.requireNumber(file, row, 'apReward', item.apReward);
      ctx.requireNumber(file, row, 'cashReward', item.cashReward);
      ctx.requireNumber(file, row, 'pnp', item.pnp);
      ctx.requireNumber(file, row, 'stress', item.stress);
      ctx.requireString(file, row, 'appears', item.appears);
      if (item.affinity !== undefined) {
        if (ctx.requireObject(file, row, 'affinity', item.affinity)) {
          ctx.requireNumber(file, row, 'affinity.value', item.affinity.value);
          ctx.requireString(file, row, 'affinity.text', item.affinity.text);
        }
      }
      ctx.optionalStatusAndFlags(file, row, item);
    });
  }

  if (ctx.requireObject(file, 'rules', 'rules', raw.rules)) {
    ctx.requireNumber(file, 'rules', 'perDay', raw.rules.perDay);
    ctx.requireNumber(file, 'rules', 'maxApPerDay', raw.rules.maxApPerDay);
    ctx.optionalStatusAndFlags(file, 'rules', raw.rules);
    if (ctx.requireObject(file, 'rules.dailySet', 'dailySet', raw.rules.dailySet)) {
      if (ctx.requireStringArray(file, 'rules.dailySet', 'always', raw.rules.dailySet.always)) {
        for (const qId of raw.rules.dailySet.always) {
          if (!questIds.has(qId)) {
            ctx.add(file, 'rules.dailySet', 'always', `Tham chiếu quest id không tồn tại "${qId}"`);
          }
        }
      }
      if (ctx.requireStringArray(file, 'rules.dailySet', 'oneOf', raw.rules.dailySet.oneOf)) {
        for (const qId of raw.rules.dailySet.oneOf) {
          if (!questIds.has(qId)) {
            ctx.add(file, 'rules.dailySet', 'oneOf', `Tham chiếu quest id không tồn tại "${qId}"`);
          }
        }
      }
    }
  }
}

function validateEconomyGigs(
  ctx: ValidationContext,
  raw: unknown,
  skillIds: ReadonlySet<string>,
): void {
  const file: ConfigFileName = 'config_economy_gigs.json';
  if (!validateMeta(ctx, file, raw)) return;

  if (ctx.requireObject(file, 'rules', 'rules', raw.rules)) {
    ctx.requireString(file, 'rules', 'text', raw.rules.text);
    ctx.requireNumber(file, 'rules', 'repeatPnpPerDay', raw.rules.repeatPnpPerDay);
    ctx.requireBoolean(file, 'rules', 'rankAffectsCash', raw.rules.rankAffectsCash);
  }

  if (ctx.requireArray(file, 'jobs', 'jobs', raw.jobs)) {
    const seenIds = new Map<string | number, string>();
    raw.jobs.forEach((item, idx) => {
      const row = formatRowLabel('jobs', idx, item);
      if (!ctx.requireObject(file, row, 'entry', item)) return;
      if (ctx.requireString(file, row, 'id', item.id)) {
        trackDuplicateKey(ctx, file, row, 'id', item.id, seenIds);
      }
      ctx.requireString(file, row, 'name', item.name);
      ctx.requireEnum(file, row, 'kind', item.kind, ['job', 'gig']);
      ctx.requireEnum(file, row, 'branch', item.branch, ['solo', 'actor', 'both']);
      ctx.requireNumber(file, row, 'ap', item.ap);
      ctx.requireNumber(file, row, 'cashReward', item.cashReward);
      if (item.cashSkillBonus !== null) {
        if (ctx.requireObject(file, row, 'cashSkillBonus', item.cashSkillBonus)) {
          if (ctx.requireString(file, row, 'cashSkillBonus.skill', item.cashSkillBonus.skill)) {
            if (skillIds.size > 0 && !skillIds.has(item.cashSkillBonus.skill)) {
              ctx.add(
                file,
                row,
                'cashSkillBonus.skill',
                `Tham chiếu skill không tồn tại "${item.cashSkillBonus.skill}"`,
              );
            }
          }
          ctx.requireNumber(file, row, 'cashSkillBonus.multiplier', item.cashSkillBonus.multiplier);
          ctx.requireNumber(file, row, 'cashSkillBonus.cap', item.cashSkillBonus.cap);
          ctx.requireEnum(file, row, 'cashSkillBonus.rounding', item.cashSkillBonus.rounding, [
            'floor',
            'round',
            'ceil',
          ]);
        }
      }
      ctx.requireNumber(file, row, 'stress', item.stress);
      ctx.requireNumber(file, row, 'pnp', item.pnp);
      if (ctx.requireObject(file, row, 'skillGains', item.skillGains)) {
        for (const [sId, gainVal] of Object.entries(item.skillGains)) {
          if (!isFiniteNumber(gainVal)) {
            ctx.add(file, row, `skillGains.${sId}`, 'Sai kiểu (cần number)');
          }
          if (skillIds.size > 0 && !skillIds.has(sId)) {
            ctx.add(file, row, `skillGains.${sId}`, `Tham chiếu skill không tồn tại "${sId}"`);
          }
        }
      }
      ctx.requireNumber(file, row, 'dailyLimit', item.dailyLimit);
      ctx.requireNumber(file, row, 'lockStressAtLeast', item.lockStressAtLeast);
      ctx.validateUnlock(file, row, 'unlock', item.unlock);
      if (item.followers !== undefined) {
        if (ctx.requireObject(file, row, 'followers', item.followers)) {
          ctx.requireNumber(file, row, 'followers.min', item.followers.min);
          ctx.requireNumber(file, row, 'followers.max', item.followers.max);
        }
      }
      ctx.optionalStatusAndFlags(file, row, item);
    });
  }
}

function validateInteractiveCores(
  ctx: ValidationContext,
  raw: unknown,
  skillIds: ReadonlySet<string>,
): void {
  const file: ConfigFileName = 'config_interactive_cores.json';
  if (!validateMeta(ctx, file, raw)) return;

  if (ctx.requireArray(file, 'cores', 'cores', raw.cores)) {
    const seenIds = new Map<string | number, string>();
    raw.cores.forEach((item, idx) => {
      const row = formatRowLabel('cores', idx, item);
      if (!ctx.requireObject(file, row, 'entry', item)) return;
      if (ctx.requireString(file, row, 'id', item.id)) {
        trackDuplicateKey(ctx, file, row, 'id', item.id, seenIds);
      }
      ctx.requireString(file, row, 'name', item.name);
      ctx.requireEnum(file, row, 'family', item.family, [
        'TIMING',
        'SEQUENCE',
        'MATCHER',
        'CRISIS',
        'DRAFTING',
      ]);
      if (ctx.requireString(file, row, 'skill', item.skill)) {
        if (skillIds.size > 0 && !skillIds.has(item.skill)) {
          ctx.add(file, row, 'skill', `Tham chiếu skill không tồn tại "${item.skill}"`);
        }
      }
      ctx.requireString(file, row, 'durationText', item.durationText);
      ctx.requireString(file, row, 'scoringText', item.scoringText);
      ctx.requireObject(file, row, 'params', item.params);
      ctx.requireArray(file, row, 'prompts', item.prompts);
      ctx.optionalStatusAndFlags(file, row, item);
    });
  }
}

function validateLeisureChess(ctx: ValidationContext, raw: unknown): void {
  const file: ConfigFileName = 'config_leisure_chess_4.json';
  if (!validateMeta(ctx, file, raw)) return;

  if (ctx.requireObject(file, 'rules', 'rules', raw.rules)) {
    ctx.requireNumber(file, 'rules', 'ap', raw.rules.ap);
    ctx.requireNumber(file, 'rules', 'cash', raw.rules.cash);
    ctx.requireString(file, 'rules', 'location', raw.rules.location);
    if (ctx.requireObject(file, 'rules.firstWinPerDay', 'firstWinPerDay', raw.rules.firstWinPerDay)) {
      ctx.requireNumber(file, 'rules.firstWinPerDay', 'stress', raw.rules.firstWinPerDay.stress);
      ctx.requireNumber(file, 'rules.firstWinPerDay', 'cashReward', raw.rules.firstWinPerDay.cashReward);
      ctx.requireNumber(file, 'rules.firstWinPerDay', 'rumor', raw.rules.firstWinPerDay.rumor);
    }
    ctx.requireBoolean(file, 'rules', 'laterGamesReward', raw.rules.laterGamesReward);
  }

  if (ctx.requireArray(file, 'games', 'games', raw.games)) {
    const seenIds = new Map<string | number, string>();
    raw.games.forEach((item, idx) => {
      const row = formatRowLabel('games', idx, item);
      if (!ctx.requireObject(file, row, 'entry', item)) return;
      if (ctx.requireString(file, row, 'id', item.id)) {
        trackDuplicateKey(ctx, file, row, 'id', item.id, seenIds);
      }
      ctx.requireString(file, row, 'name', item.name);
      ctx.requireString(file, row, 'opponent', item.opponent);
      ctx.requireString(file, row, 'rule', item.rule);
      ctx.requireString(file, row, 'winLine', item.winLine);
      ctx.optionalStatusAndFlags(file, row, item);
    });
  }
}

function validateLeisureFishing(ctx: ValidationContext, raw: unknown): Set<string> {
  const file: ConfigFileName = 'config_leisure_fishing_12.json';
  const fishIds = new Set<string>();
  if (!validateMeta(ctx, file, raw)) return fishIds;

  if (ctx.requireObject(file, 'rules', 'rules', raw.rules)) {
    ctx.requireNumber(file, 'rules', 'ap', raw.rules.ap);
    ctx.requireString(file, 'rules', 'location', raw.rules.location);
    ctx.requireNumber(file, 'rules', 'sellMaxPerDay', raw.rules.sellMaxPerDay);
    ctx.requireNumber(file, 'rules', 'sellCashMaxPerDay', raw.rules.sellCashMaxPerDay);
    ctx.requireNumber(file, 'rules', 'storageSlots', raw.rules.storageSlots);
    ctx.requireString(file, 'rules', 'pick', raw.rules.pick);
    ctx.requireString(file, 'rules', 'fallback', raw.rules.fallback);
  }

  const slotIds = new Set<string>();
  if (ctx.requireArray(file, 'timeSlots', 'timeSlots', raw.timeSlots)) {
    const seenSlotIds = new Map<string | number, string>();
    raw.timeSlots.forEach((item, idx) => {
      const row = formatRowLabel('timeSlots', idx, item);
      if (!ctx.requireObject(file, row, 'entry', item)) return;
      if (ctx.requireString(file, row, 'id', item.id)) {
        trackDuplicateKey(ctx, file, row, 'id', item.id, seenSlotIds);
        slotIds.add(item.id);
      }
      ctx.requireString(file, row, 'name', item.name);
      ctx.requireString(file, row, 'gameFrom', item.gameFrom);
      ctx.requireString(file, row, 'gameTo', item.gameTo);
      ctx.requireNullableString(file, row, 'vnTimeText', item.vnTimeText);
    });
  }

  if (ctx.requireArray(file, 'baits', 'baits', raw.baits)) {
    const seenBaitIds = new Map<string | number, string>();
    raw.baits.forEach((item, idx) => {
      const row = formatRowLabel('baits', idx, item);
      if (!ctx.requireObject(file, row, 'entry', item)) return;
      if (ctx.requireString(file, row, 'id', item.id)) {
        trackDuplicateKey(ctx, file, row, 'id', item.id, seenBaitIds);
      }
      ctx.requireString(file, row, 'name', item.name);
      ctx.requireNumber(file, row, 'cashCost', item.cashCost);
      if (ctx.requireObject(file, row, 'rates', item.rates)) {
        for (const r of ['common', 'uncommon', 'rare', 'epic']) {
          ctx.requireNumber(file, row, `rates.${r}`, item.rates[r]);
        }
      }
      ctx.requireBoolean(file, row, 'default', item.default);
      ctx.optionalStatusAndFlags(file, row, item);
    });
  }

  if (ctx.requireArray(file, 'fish', 'fish', raw.fish)) {
    const seenFishIds = new Map<string | number, string>();
    raw.fish.forEach((item, idx) => {
      const row = formatRowLabel('fish', idx, item);
      if (!ctx.requireObject(file, row, 'entry', item)) return;
      if (ctx.requireString(file, row, 'id', item.id)) {
        trackDuplicateKey(ctx, file, row, 'id', item.id, seenFishIds);
        fishIds.add(item.id);
      }
      ctx.requireString(file, row, 'name', item.name);
      ctx.requireEnum(file, row, 'rarity', item.rarity, ['common', 'uncommon', 'rare', 'epic']);
      ctx.requireNumber(file, row, 'sellCash', item.sellCash);
      if (ctx.requireStringArray(file, row, 'slots', item.slots)) {
        for (const s of item.slots) {
          if (slotIds.size > 0 && !slotIds.has(s)) {
            ctx.add(file, row, 'slots', `Tham chiếu khung giờ không tồn tại "${s}"`);
          }
        }
      }
      ctx.requireString(file, row, 'useText', item.useText);
      if (item.gift !== null) {
        if (ctx.requireObject(file, row, 'gift', item.gift)) {
          ctx.requireString(file, row, 'gift.npc', item.gift.npc);
          ctx.requireNumber(file, row, 'gift.affinity', item.gift.affinity);
        }
      }
      ctx.optionalStatusAndFlags(file, row, item);
    });
  }

  return fishIds;
}

function validateLeisureCooking(
  ctx: ValidationContext,
  raw: unknown,
  fishIds: ReadonlySet<string>,
  skillIds: ReadonlySet<string>,
): void {
  const file: ConfigFileName = 'config_leisure_cooking_10.json';
  if (!validateMeta(ctx, file, raw)) return;

  if (ctx.requireObject(file, 'rules', 'rules', raw.rules)) {
    ctx.requireNumber(file, 'rules', 'maxDishesPerDay', raw.rules.maxDishesPerDay);
    ctx.requireNumber(file, 'rules', 'maxActiveBuffs', raw.rules.maxActiveBuffs);
    ctx.requireBoolean(file, 'rules', 'newBuffReplacesOld', raw.rules.newBuffReplacesOld);
    ctx.requireString(file, 'rules', 'text', raw.rules.text);
  }

  if (ctx.requireArray(file, 'dishes', 'dishes', raw.dishes)) {
    const seenIds = new Map<string | number, string>();
    raw.dishes.forEach((item, idx) => {
      const row = formatRowLabel('dishes', idx, item);
      if (!ctx.requireObject(file, row, 'entry', item)) return;
      if (ctx.requireString(file, row, 'id', item.id)) {
        trackDuplicateKey(ctx, file, row, 'id', item.id, seenIds);
      }
      ctx.requireString(file, row, 'name', item.name);
      ctx.requireNumber(file, row, 'ap', item.ap);
      ctx.requireNumber(file, row, 'cashDelta', item.cashDelta);
      ctx.requireNumber(file, row, 'stress', item.stress);
      ctx.requireNullableString(file, row, 'fish', item.fish);
      if (typeof item.fish === 'string' && fishIds.size > 0 && !fishIds.has(item.fish)) {
        ctx.add(file, row, 'fish', `Tham chiếu mã cá không tồn tại "${item.fish}"`);
      }
      ctx.requireString(file, row, 'ingredientsText', item.ingredientsText);
      if (item.buff !== null) {
        if (ctx.requireObject(file, row, 'buff', item.buff)) {
          ctx.requireNumber(file, row, 'buff.stressReductionPct', item.buff.stressReductionPct);
          ctx.requireNumber(file, row, 'buff.sessions', item.buff.sessions);
          if (item.buff.skills !== 'all') {
            if (ctx.requireStringArray(file, row, 'buff.skills', item.buff.skills)) {
              for (const sId of item.buff.skills) {
                if (skillIds.size > 0 && !skillIds.has(sId)) {
                  ctx.add(file, row, 'buff.skills', `Tham chiếu skill không tồn tại "${sId}"`);
                }
              }
            }
          }
        }
      }
      if (item.gift !== null) {
        if (ctx.requireObject(file, row, 'gift', item.gift)) {
          if (item.gift.npcs !== 'all') {
            ctx.requireStringArray(file, row, 'gift.npcs', item.gift.npcs);
          }
          ctx.requireNumber(file, row, 'gift.affinity', item.gift.affinity);
        }
      }
      ctx.requireString(file, row, 'effectText', item.effectText);
      ctx.optionalStatusAndFlags(file, row, item);
    });
  }
}

function validateLeisureFlowers(ctx: ValidationContext, raw: unknown): void {
  const file: ConfigFileName = 'config_leisure_flowers_6.json';
  if (!validateMeta(ctx, file, raw)) return;

  if (ctx.requireObject(file, 'rules', 'rules', raw.rules)) {
    ctx.requireNumber(file, 'rules', 'ap', raw.rules.ap);
    ctx.requireString(file, 'rules', 'shop', raw.rules.shop);
    ctx.requireNumber(file, 'rules', 'maxVasesPerDay', raw.rules.maxVasesPerDay);
    ctx.requireNumber(file, 'rules', 'displayRealDays', raw.rules.displayRealDays);
    ctx.requireBoolean(file, 'rules', 'stackable', raw.rules.stackable);
    ctx.requireNumber(file, 'rules', 'restExtraStress', raw.rules.restExtraStress);
    ctx.requireNumber(file, 'rules', 'giftAffinityLiked', raw.rules.giftAffinityLiked);
    ctx.requireNumber(file, 'rules', 'giftAffinityOther', raw.rules.giftAffinityOther);
  }

  if (ctx.requireArray(file, 'flowers', 'flowers', raw.flowers)) {
    const seenIds = new Map<string | number, string>();
    raw.flowers.forEach((item, idx) => {
      const row = formatRowLabel('flowers', idx, item);
      if (!ctx.requireObject(file, row, 'entry', item)) return;
      if (ctx.requireString(file, row, 'id', item.id)) {
        trackDuplicateKey(ctx, file, row, 'id', item.id, seenIds);
      }
      ctx.requireString(file, row, 'name', item.name);
      ctx.requireNumber(file, row, 'cashCost', item.cashCost);
      ctx.requireString(file, row, 'tag', item.tag);
      ctx.requireString(file, row, 'tagName', item.tagName);
      ctx.requireStringArray(file, row, 'likedBy', item.likedBy);
      ctx.optionalStatusAndFlags(file, row, item);
    });
  }
}

function validateLeisureVenuesNpc(ctx: ValidationContext, raw: unknown): void {
  const file: ConfigFileName = 'config_leisure_venues_npc.json';
  if (!validateMeta(ctx, file, raw)) return;

  if (ctx.requireArray(file, 'activities', 'activities', raw.activities)) {
    const seenIds = new Map<string | number, string>();
    raw.activities.forEach((item, idx) => {
      const row = formatRowLabel('activities', idx, item);
      if (!ctx.requireObject(file, row, 'entry', item)) return;
      if (ctx.requireString(file, row, 'id', item.id)) {
        trackDuplicateKey(ctx, file, row, 'id', item.id, seenIds);
      }
      ctx.requireString(file, row, 'name', item.name);
      ctx.requireNumber(file, row, 'ap', item.ap);
      ctx.requireNumber(file, row, 'cashDelta', item.cashDelta);
      ctx.requireNumber(file, row, 'stress', item.stress);
      ctx.requireNumber(file, row, 'dailyLimit', item.dailyLimit);
      ctx.validateUnlock(file, row, 'unlock', item.unlock);
      ctx.requireString(file, row, 'ruleText', item.ruleText);
      ctx.requireNullableString(file, row, 'note', item.note);
      ctx.optionalStatusAndFlags(file, row, item);
    });
  }
}

function validateLevels(ctx: ValidationContext, raw: unknown): void {
  const file: ConfigFileName = 'config_levels.json';
  if (!validateMeta(ctx, file, raw)) return;

  if (ctx.requireArray(file, 'levels', 'levels', raw.levels)) {
    const seenLevels = new Map<string | number, string>();
    raw.levels.forEach((item, idx) => {
      const row = formatRowLabel('levels', idx, item, 'level');
      if (!ctx.requireObject(file, row, 'entry', item)) return;
      if (ctx.requireNumber(file, row, 'level', item.level)) {
        trackDuplicateKey(ctx, file, row, 'level', item.level, seenLevels);
      }
      ctx.requireNumber(file, row, 'adr', item.adr);
      ctx.requireNullableString(file, row, 'unlocks', item.unlocks);
      ctx.optionalStatusAndFlags(file, row, item);
    });
  }
}

function validateShopOutfits(ctx: ValidationContext, raw: unknown): void {
  const file: ConfigFileName = 'config_shop_outfits.json';
  if (!validateMeta(ctx, file, raw)) return;

  if (ctx.requireObject(file, 'rules', 'rules', raw.rules)) {
    ctx.requireBoolean(file, 'rules', 'addsSkill', raw.rules.addsSkill);
    if (ctx.requireObject(file, 'rules.conceptFit', 'conceptFit', raw.rules.conceptFit)) {
      ctx.requireNumber(file, 'rules.conceptFit', 'match', raw.rules.conceptFit.match);
      ctx.requireNumber(file, 'rules.conceptFit', 'neutral', raw.rules.conceptFit.neutral);
      ctx.requireNumber(file, 'rules.conceptFit', 'mismatch', raw.rules.conceptFit.mismatch);
    }
  }

  if (ctx.requireArray(file, 'items', 'items', raw.items)) {
    const seenIds = new Map<string | number, string>();
    raw.items.forEach((item, idx) => {
      const row = formatRowLabel('items', idx, item);
      if (!ctx.requireObject(file, row, 'entry', item)) return;
      if (ctx.requireString(file, row, 'id', item.id)) {
        trackDuplicateKey(ctx, file, row, 'id', item.id, seenIds);
      }
      ctx.requireString(file, row, 'name', item.name);
      ctx.requireEnum(file, row, 'kind', item.kind, ['outfit', 'service', 'gift']);
      ctx.requireNumber(file, row, 'cashDelta', item.cashDelta);
      ctx.requireString(file, row, 'tagOrUse', item.tagOrUse);
      ctx.requireNullableString(file, row, 'note', item.note);
      if (item.affinity !== undefined) {
        ctx.requireNumber(file, row, 'affinity', item.affinity);
      }
      ctx.optionalStatusAndFlags(file, row, item);
    });
  }
}

function validateStatusPosts(
  ctx: ValidationContext,
  raw: unknown,
  fishIds: ReadonlySet<string>,
): void {
  const file: ConfigFileName = 'config_status_posts.json';
  if (!validateMeta(ctx, file, raw)) return;

  if (ctx.requireObject(file, 'rules', 'rules', raw.rules)) {
    ctx.requireNumber(file, 'rules', 'ap', raw.rules.ap);
    ctx.requireNumber(file, 'rules', 'cash', raw.rules.cash);
    ctx.requireNumber(file, 'rules', 'rewardedPerDay', raw.rules.rewardedPerDay);
    ctx.requireNumber(file, 'rules', 'stress', raw.rules.stress);
    ctx.requireNumber(file, 'rules', 'followersPerPopularity', raw.rules.followersPerPopularity);
    ctx.requireString(file, 'rules', 'negativeCommentText', raw.rules.negativeCommentText);
  }

  if (ctx.requireArray(file, 'topics', 'topics', raw.topics)) {
    const seenIds = new Map<string | number, string>();
    raw.topics.forEach((item, idx) => {
      const row = formatRowLabel('topics', idx, item);
      if (!ctx.requireObject(file, row, 'entry', item)) return;
      if (ctx.requireString(file, row, 'id', item.id)) {
        trackDuplicateKey(ctx, file, row, 'id', item.id, seenIds);
      }
      ctx.requireString(file, row, 'name', item.name);
      if (ctx.requireObject(file, row, 'followers', item.followers)) {
        ctx.requireNumber(file, row, 'followers.min', item.followers.min);
        ctx.requireNumber(file, row, 'followers.max', item.followers.max);
      }
      ctx.requireString(file, row, 'tone', item.tone);
      ctx.requireString(file, row, 'sample', item.sample);
      if (item.unlock !== undefined) {
        ctx.validateUnlock(file, row, 'unlock', item.unlock);
        if (
          isRecord(item.unlock) &&
          typeof item.unlock.fishCaught === 'string' &&
          fishIds.size > 0 &&
          !fishIds.has(item.unlock.fishCaught)
        ) {
          ctx.add(
            file,
            row,
            'unlock.fishCaught',
            `Tham chiếu mã cá không tồn tại "${item.unlock.fishCaught}"`,
          );
        }
      }
      ctx.optionalStatusAndFlags(file, row, item);
    });
  }
}

function validateTrainingVenues(ctx: ValidationContext, raw: unknown): void {
  const file: ConfigFileName = 'config_training_venues.json';
  if (!validateMeta(ctx, file, raw)) return;

  if (ctx.requireArray(file, 'venues', 'venues', raw.venues)) {
    const seenIds = new Map<string | number, string>();
    raw.venues.forEach((item, idx) => {
      const row = formatRowLabel('venues', idx, item);
      if (!ctx.requireObject(file, row, 'entry', item)) return;
      if (ctx.requireString(file, row, 'id', item.id)) {
        trackDuplicateKey(ctx, file, row, 'id', item.id, seenIds);
      }
      ctx.requireString(file, row, 'name', item.name);
      ctx.requireNumber(file, row, 'ap', item.ap);
      ctx.requireNumber(file, row, 'cashCost', item.cashCost);
      ctx.requireNumber(file, row, 'baseGain', item.baseGain);
      ctx.requireNumber(file, row, 'Q', item.Q);
      ctx.requireNumber(file, row, 'baseStress', item.baseStress);
      ctx.requireNullableNumber(file, row, 'dailyLimit', item.dailyLimit);
      ctx.requireNumber(file, row, 'lockStressAtLeast', item.lockStressAtLeast);
      ctx.validateUnlock(file, row, 'unlock', item.unlock);
      ctx.optionalStatusAndFlags(file, row, item);
    });
  }
}

function validateLockStressRule(
  ctx: ValidationContext,
  file: ConfigFileName,
  row: string,
  value: unknown,
): void {
  if (value === undefined) {
    ctx.add(file, row, 'lockStressAtLeast', 'Thiếu trường bắt buộc (number, object hoặc null)');
    return;
  }
  if (value === null || isFiniteNumber(value)) {
    return;
  }
  if (isRecord(value)) {
    for (const [k, v] of Object.entries(value)) {
      if (!isFiniteNumber(v)) {
        ctx.add(file, row, `lockStressAtLeast.${k}`, 'Sai kiểu (cần number)');
      }
    }
    return;
  }
  ctx.add(file, row, 'lockStressAtLeast', 'Sai kiểu (cần number, object map hoặc null)');
}

function validateUnlockRules(
  ctx: ValidationContext,
  raw: unknown,
  fishIds: ReadonlySet<string>,
): void {
  const file: ConfigFileName = 'config_unlock_rules.json';
  if (!validateMeta(ctx, file, raw)) return;

  if (ctx.requireArray(file, 'locations', 'locations', raw.locations)) {
    const seenIds = new Map<string | number, string>();
    raw.locations.forEach((item, idx) => {
      const row = formatRowLabel('locations', idx, item);
      if (!ctx.requireObject(file, row, 'entry', item)) return;
      if (ctx.requireString(file, row, 'id', item.id)) {
        trackDuplicateKey(ctx, file, row, 'id', item.id, seenIds);
      }
      ctx.requireString(file, row, 'name', item.name);
      ctx.validateUnlock(file, row, 'unlock', item.unlock);
      validateLockStressRule(ctx, file, row, item.lockStressAtLeast);
      ctx.requireNullableString(file, row, 'activitiesText', item.activitiesText);
      ctx.optionalStatusAndFlags(file, row, item);
    });
  }

  if (ctx.requireArray(file, 'activities', 'activities', raw.activities)) {
    const seenIds = new Map<string | number, string>();
    raw.activities.forEach((item, idx) => {
      const row = formatRowLabel('activities', idx, item);
      if (!ctx.requireObject(file, row, 'entry', item)) return;
      if (ctx.requireString(file, row, 'id', item.id)) {
        trackDuplicateKey(ctx, file, row, 'id', item.id, seenIds);
      }
      ctx.requireString(file, row, 'name', item.name);
      ctx.validateUnlock(file, row, 'unlock', item.unlock);
      validateLockStressRule(ctx, file, row, item.lockStressAtLeast);
      ctx.requireNullableString(file, row, 'note', item.note);
      ctx.optionalStatusAndFlags(file, row, item);
    });
  }

  if (ctx.requireArray(file, 'features', 'features', raw.features)) {
    const seenIds = new Map<string | number, string>();
    raw.features.forEach((item, idx) => {
      const row = formatRowLabel('features', idx, item);
      if (!ctx.requireObject(file, row, 'entry', item)) return;
      if (ctx.requireString(file, row, 'id', item.id)) {
        trackDuplicateKey(ctx, file, row, 'id', item.id, seenIds);
      }
      ctx.requireString(file, row, 'name', item.name);
      ctx.validateUnlock(file, row, 'unlock', item.unlock);
      if (
        isRecord(item.unlock) &&
        typeof item.unlock.fishCaught === 'string' &&
        fishIds.size > 0 &&
        !fishIds.has(item.unlock.fishCaught)
      ) {
        ctx.add(
          file,
          row,
          'unlock.fishCaught',
          `Tham chiếu mã cá không tồn tại "${item.unlock.fishCaught}"`,
        );
      }
      ctx.requireNullableString(file, row, 'detail', item.detail);
      ctx.optionalStatusAndFlags(file, row, item);
    });
  }

  if (ctx.requireArray(file, 'titles', 'titles', raw.titles)) {
    const seenIds = new Map<string | number, string>();
    raw.titles.forEach((item, idx) => {
      const row = formatRowLabel('titles', idx, item);
      if (!ctx.requireObject(file, row, 'entry', item)) return;
      if (ctx.requireString(file, row, 'id', item.id)) {
        trackDuplicateKey(ctx, file, row, 'id', item.id, seenIds);
      }
      ctx.requireString(file, row, 'name', item.name);
      ctx.requireString(file, row, 'type', item.type);
      ctx.requireString(file, row, 'unlockText', item.unlockText);
      if (item.unlock !== undefined) {
        ctx.validateUnlock(file, row, 'unlock', item.unlock);
      }
      ctx.optionalStatusAndFlags(file, row, item);
    });
  }
}

export type RawGameConfigBundle = Record<keyof GameConfigBundle, unknown>;

export function validateGameConfigBundle(rawBundle: RawGameConfigBundle): GameConfigBundle {
  const ctx = new ValidationContext();

  validateBalanceFactors(ctx, rawBundle.balanceFactors);
  validateCareerRank(ctx, rawBundle.careerRank);
  const skillIds = validateCoreSkillsAdr(ctx, rawBundle.coreSkillsAdr);
  validateDailyQuests(ctx, rawBundle.dailyQuests);
  validateEconomyGigs(ctx, rawBundle.economyGigs, skillIds);
  validateInteractiveCores(ctx, rawBundle.interactiveCores, skillIds);
  validateLeisureChess(ctx, rawBundle.leisureChess);
  const fishIds = validateLeisureFishing(ctx, rawBundle.leisureFishing);
  validateLeisureCooking(ctx, rawBundle.leisureCooking, fishIds, skillIds);
  validateLeisureFlowers(ctx, rawBundle.leisureFlowers);
  validateLeisureVenuesNpc(ctx, rawBundle.leisureVenuesNpc);
  validateLevels(ctx, rawBundle.levels);
  validateShopOutfits(ctx, rawBundle.shopOutfits);
  validateStatusPosts(ctx, rawBundle.statusPosts, fishIds);
  validateTrainingVenues(ctx, rawBundle.trainingVenues);
  validateUnlockRules(ctx, rawBundle.unlockRules, fishIds);

  if (ctx.issues.length > 0) {
    throw new ConfigValidationError(ctx.issues);
  }

  return rawBundle as unknown as GameConfigBundle;
}
