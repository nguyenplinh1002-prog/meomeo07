import dailyQuestsTuningRaw from './config_daily_quests_tuning.json';

export interface DailyQuestsTuningFile {
  _meta: {
    source: string;
    note: string;
  };
  status: 'tam';
  oneOfSelection: {
    status: 'tam';
    weights: Record<string, number>;
  };
}

let loggedDailyQuestTuning = false;

export function getDailyQuestsTuning(
  logger: Pick<Console, 'info'> = console,
  forceLog = false,
): DailyQuestsTuningFile {
  const file = dailyQuestsTuningRaw as DailyQuestsTuningFile;
  if ((!loggedDailyQuestTuning || forceLog) && typeof logger?.info === 'function') {
    logger.info(
      '[SPOTLIGHT][status=tam] config_daily_quests_tuning.json -> oneOfSelection.weights (DQ_TRAIN_2=0.5, DQ_RANK_A=0.5 — tỷ lệ quay nhiệm vụ ngày tạm)',
    );
    loggedDailyQuestTuning = true;
  }
  return file;
}
