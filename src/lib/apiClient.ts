import type {
  ActionRequestPayload,
  ActionResponse,
} from '../shared/rules/actionTypes';

export class NetworkActionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'NetworkActionError';
  }
}

/**
 * Single client gateway to POST /api/action.
 * Sends ONLY the 5 allowed fields per docs/RULES.md + Bearer access token.
 * Throws NetworkActionError on transport failure so callers preserve and reuse the old idempotencyKey.
 */
export async function postGameAction(
  accessToken: string,
  payload: ActionRequestPayload,
): Promise<ActionResponse> {
  const sanitizedBody: ActionRequestPayload = {
    activityId: payload.activityId,
    ...(payload.skillId !== undefined ? { skillId: payload.skillId } : {}),
    ...(payload.choiceId !== undefined ? { choiceId: payload.choiceId } : {}),
    ...(payload.scorePercent !== undefined
      ? { scorePercent: payload.scorePercent }
      : {}),
    ...(payload.idempotencyKey !== undefined
      ? { idempotencyKey: payload.idempotencyKey }
      : {}),
  };

  let response: Response;
  try {
    response = await fetch('/api/action', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify(sanitizedBody),
    });
  } catch {
    throw new NetworkActionError(
      'Mất kết nối mạng. Bấm lại để gửi tiếp bằng đúng lượt cũ, không bị trừ hai lần.',
    );
  }

  let parsed: unknown;
  try {
    parsed = await response.json();
  } catch {
    return {
      ok: false,
      reason: `Máy chủ phản hồi không hợp lệ (mã ${response.status}).`,
    };
  }

  if (parsed && typeof parsed === 'object' && 'ok' in parsed) {
    return parsed as ActionResponse;
  }

  return {
    ok: false,
    reason: 'Phản hồi từ máy chủ không đúng định dạng.',
  };
}
