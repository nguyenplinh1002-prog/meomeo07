import core1aTuningRaw from './config_core_1a_tuning.json';
import { getInteractiveCoresConfig } from './gameConfigs';

export interface Core1AMotionTuning {
  status: 'tam';
  cursorInitialPosition: number;
  cursorRiseAccel: number;
  cursorFallAccel: number;
  cursorMaxRiseSpeed: number;
  cursorMaxFallSpeed: number;
  cursorDamping: number;
  waveCenterBase: number;
  waveAmplitude: number;
  wavePrimaryHz: number;
  wavePrimaryWeight: number;
  waveSecondaryHz: number;
  waveSecondaryWeight: number;
  wavePreviewSeconds: number;
  physicsSubstepSeconds: number;
  maxFrameDeltaSeconds: number;
}

export interface Core1ATuningFile {
  _meta: {
    source: string;
    note: string;
  };
  coreId: 'CORE_1A';
  status: 'tam';
  motion: Core1AMotionTuning;
}

export interface Core1ARuntimeSpec {
  id: string;
  name: string;
  skill: string;
  durationSeconds: number;
  zoneWidthPct: number;
  motion: Core1AMotionTuning;
}

let loggedCore1AProvisional = false;

export function getCore1ATuningFile(): Core1ATuningFile {
  const file = core1aTuningRaw as Core1ATuningFile;
  if (!loggedCore1AProvisional && typeof console !== 'undefined') {
    console.info(
      '[SPOTLIGHT][status=tam] config_core_1a_tuning.json -> motion (id=CORE_1A, name="Giữ hơi - thông số tốc độ & sóng tạm")',
    );
    loggedCore1AProvisional = true;
  }
  return file;
}

/**
 * Combines authoritative spreadsheet values from config_interactive_cores.json
 * (seconds = 15, zoneWidthPct = 0.28) with provisional status="tam" motion speeds
 * from config_core_1a_tuning.json.
 */
export function getCore1ARuntimeSpec(): Core1ARuntimeSpec {
  const coresConfig = getInteractiveCoresConfig();
  const core1a = coresConfig.cores.find((c) => c.id === 'CORE_1A');
  if (!core1a) {
    throw new Error('Không tìm thấy cấu hình CORE_1A trong config_interactive_cores.json');
  }

  const seconds = Number(core1a.params.seconds);
  const zoneWidthPct = Number(core1a.params.zoneWidthPct);
  if (!Number.isFinite(seconds) || seconds <= 0) {
    throw new Error('CORE_1A.params.seconds không hợp lệ trong config_interactive_cores.json');
  }
  if (!Number.isFinite(zoneWidthPct) || zoneWidthPct <= 0 || zoneWidthPct >= 1) {
    throw new Error('CORE_1A.params.zoneWidthPct không hợp lệ trong config_interactive_cores.json');
  }

  const tuning = getCore1ATuningFile();
  return {
    id: core1a.id,
    name: core1a.name,
    skill: core1a.skill,
    durationSeconds: seconds,
    zoneWidthPct,
    motion: tuning.motion,
  };
}
