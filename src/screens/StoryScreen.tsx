import { useEffect, useState } from 'react';
import { ScreenScaffold } from '../components/ScreenScaffold';
import { VisualPlaceholderBox } from '../components/VisualPlaceholderBox';
import { getCoreSkillsAdrConfig } from '../data/gameConfigs';
import {
  getBranchSkills,
  PROLOGUE_ACTIVITY_ID,
} from '../shared/rules/actionRules';
import type {
  ActionRequestPayload,
  ActionResponse,
  PlayerPublicState,
} from '../shared/rules/actionTypes';
import type { BranchId } from '../shared/rules/configTypes';
import {
  CHAPTER_1_ACTIVITY_ID,
  CHAPTER_2_ACTIVITY_ID,
} from '../shared/rules/dailyLoopRules';

interface StoryScreenProps {
  player: PlayerPublicState | null;
  busyActionKey: string | null;
  feedback: { ok: boolean; text: string } | null;
  onDispatchAction: (
    payload: Omit<ActionRequestPayload, 'idempotencyKey'>,
  ) => Promise<ActionResponse | null>;
}

export function StoryScreen({
  player,
  busyActionKey,
  feedback,
  onDispatchAction,
}: StoryScreenProps) {
  const [selectedBranch, setSelectedBranch] = useState<BranchId>('solo');
  const branchSkills = getBranchSkills(selectedBranch);
  const [selectedSkillId, setSelectedSkillId] = useState<string>(
    branchSkills[0]?.id ?? 'skill_vocal',
  );

  useEffect(() => {
    const valid = branchSkills.some((s) => s.id === selectedSkillId);
    if (!valid && branchSkills.length > 0) {
      setSelectedSkillId(branchSkills[0].id);
    }
  }, [branchSkills, selectedSkillId]);

  const talentBonus = getCoreSkillsAdrConfig().prologueTalentBonus;
  const isSubmittingPrologue = Boolean(
    busyActionKey && busyActionKey.startsWith(PROLOGUE_ACTIVITY_ID),
  );
  const isSubmittingCh1 = busyActionKey === CHAPTER_1_ACTIVITY_ID;
  const isSubmittingCh2 = busyActionKey === CHAPTER_2_ACTIVITY_ID;

  return (
    <ScreenScaffold tabId="story" title="Cốt truyện">
      {feedback ? (
        <div
          role={feedback.ok ? 'status' : 'alert'}
          className={`mb-4 rounded-xl border px-3.5 py-2.5 text-[13px] leading-relaxed ${
            feedback.ok
              ? 'border-sea/50 bg-sea-soft/60 text-sea-deep'
              : 'border-blush bg-blush-soft/75 text-blush-deep'
          }`}
        >
          {feedback.text}
        </div>
      ) : null}

      {player ? (
        <div className="space-y-5">
          {!player.prologueDone ? (
            /* TODO: Thay nút hoàn thành Prologue tạm này bằng luồng cốt truyện đầy đủ. */
            <div className="rounded-2xl border border-beige-border bg-cream/75 p-4 space-y-4">
              <VisualPlaceholderBox
                slotId="STORY_PROLOGUE_BANNER"
                label="Khung ảnh · Cảnh mở đầu Prologue"
                size="md"
              />

              <div>
                <h2 className="text-[15px] font-semibold text-ink">
                  Prologue — Chọn nhánh & Sở trường
                </h2>
                <p className="mt-1 text-[13px] leading-relaxed text-ink-soft">
                  Chọn nhánh phát triển và 1 kỹ năng Sở trường để nhận +{talentBonus} điểm khởi đầu. Chỉ thực hiện một lần duy nhất cho mỗi nhân vật.
                </p>
              </div>

              <div className="space-y-2">
                <span className="block text-[12px] font-medium text-ink-soft">
                  Nhánh phát triển
                </span>
                <div className="grid grid-cols-2 gap-2">
                  {(['solo', 'actor'] as const).map((branch) => {
                    const active = selectedBranch === branch;
                    return (
                      <button
                        key={branch}
                        type="button"
                        onClick={() => setSelectedBranch(branch)}
                        className={`min-h-[44px] rounded-xl border text-[13px] font-semibold transition-colors duration-150 cursor-pointer focus-visible:outline-2 focus-visible:outline-sea-deep ${
                          active
                            ? 'border-sea-deep bg-sea-soft/75 text-sea-deep'
                            : 'border-beige-border bg-pearl text-ink-soft hover:text-ink'
                        }`}
                      >
                        {branch === 'solo' ? 'Nhánh Solo' : 'Nhánh Actor'}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-2">
                <label
                  htmlFor="prologue-talent-select"
                  className="block text-[12px] font-medium text-ink-soft"
                >
                  Sở trường (thuộc 6 kỹ năng của nhánh)
                </label>
                <select
                  id="prologue-talent-select"
                  value={selectedSkillId}
                  onChange={(e) => setSelectedSkillId(e.target.value)}
                  className="w-full min-h-[44px] rounded-xl border border-beige-border bg-pearl px-3 py-2 text-[13px] text-ink focus-visible:outline-2 focus-visible:outline-sea-deep"
                >
                  {branchSkills.map((skill) => (
                    <option key={skill.id} value={skill.id}>
                      {skill.name} (+{talentBonus})
                    </option>
                  ))}
                </select>
              </div>

              <p className="text-[12px] text-ink-soft">
                Chi phí: 0 AP · 0 Cash · 0 Stress
              </p>

              <button
                type="button"
                disabled={isSubmittingPrologue}
                onClick={() =>
                  void onDispatchAction({
                    activityId: PROLOGUE_ACTIVITY_ID,
                    choiceId: selectedBranch,
                    skillId: selectedSkillId,
                  })
                }
                className="w-full min-h-[46px] rounded-xl bg-sea-deep px-4 py-2.5 text-[14px] font-semibold text-pearl transition-opacity duration-150 hover:opacity-95 disabled:opacity-50 cursor-pointer focus-visible:outline-2 focus-visible:outline-sea-deep"
              >
                {isSubmittingPrologue
                  ? 'Đang xử lý...'
                  : 'Hoàn thành Prologue (tạm)'}
              </button>
            </div>
          ) : (
            <div className="rounded-2xl border border-beige-border bg-cream/65 px-4 py-4 space-y-2">
              <VisualPlaceholderBox
                slotId="STORY_PROGRESS_BANNER"
                label="Khung ảnh · Nhật ký cốt truyện"
                size="md"
              />
              <h2 className="text-[15px] font-semibold text-ink">
                Đã hoàn thành Prologue
              </h2>
              <p className="text-[13px] text-ink-soft">
                Nhánh {player.branch === 'solo' ? 'Solo' : 'Actor'} · ADR hiện tại{' '}
                <span className="font-semibold tabular-nums text-ink">
                  {player.adr.toFixed(1)}
                </span>{' '}
                · Chương đã xong:{' '}
                <span className="font-semibold tabular-nums text-ink">
                  {player.chapterDone}
                </span>
                .
              </p>
            </div>
          )}

          {/* TODO: Thay 2 nút Chương 1 & Chương 2 tạm này bằng nội dung cốt truyện đầy đủ. */}
          <div
            data-testid="story-temp-chapters"
            className="rounded-2xl border border-beige-border bg-cream/65 p-4 space-y-3"
          >
            <div>
              <h2 className="text-[14px] font-semibold text-ink">
                Mở khóa chương cốt truyện (tạm · TODO)
              </h2>
              <p className="mt-0.5 text-[12px] text-ink-soft leading-snug">
                Dùng tạm để thử mở khóa làm thêm, Ăn mì Hẻm Khói Bếp (Chương 1) và Phòng tập Xưởng Sóng (Chương 2). Chi phí: 0 AP · 0 Cash.
              </p>
            </div>

            <button
              type="button"
              data-testid="story-complete-ch1-btn"
              disabled={
                !player.prologueDone || player.chapterDone >= 1 || isSubmittingCh1
              }
              onClick={() =>
                void onDispatchAction({
                  activityId: CHAPTER_1_ACTIVITY_ID,
                })
              }
              className="w-full min-h-[44px] rounded-xl bg-sea-deep px-4 py-2.5 text-[13px] font-semibold text-pearl transition-opacity duration-150 hover:opacity-95 disabled:bg-beige disabled:text-ink-muted disabled:cursor-not-allowed cursor-pointer focus-visible:outline-2 focus-visible:outline-sea-deep"
            >
              {player.chapterDone >= 1
                ? 'Đã hoàn thành Chương 1'
                : isSubmittingCh1
                  ? 'Đang xử lý...'
                  : 'Hoàn thành Chương 1 (tạm · TODO)'}
            </button>

            <button
              type="button"
              data-testid="story-complete-ch2-btn"
              disabled={player.chapterDone < 1 || player.chapterDone >= 2 || isSubmittingCh2}
              onClick={() =>
                void onDispatchAction({
                  activityId: CHAPTER_2_ACTIVITY_ID,
                })
              }
              className="w-full min-h-[44px] rounded-xl bg-sea-deep px-4 py-2.5 text-[13px] font-semibold text-pearl transition-opacity duration-150 hover:opacity-95 disabled:bg-beige disabled:text-ink-muted disabled:cursor-not-allowed cursor-pointer focus-visible:outline-2 focus-visible:outline-sea-deep"
            >
              {player.chapterDone >= 2
                ? 'Đã hoàn thành Chương 2'
                : isSubmittingCh2
                  ? 'Đang xử lý...'
                  : 'Hoàn thành Chương 2 (tạm · TODO)'}
            </button>
          </div>
        </div>
      ) : null}
    </ScreenScaffold>
  );
}
