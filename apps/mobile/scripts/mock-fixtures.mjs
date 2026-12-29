export const MOCK_HOME_SUMMARY = {
  today: "2026-12-29",
  profile: {
    id: "u1",
    name: "陈远",
    email: "runner@running-man.app",
    max_hr: 192,
    resting_hr: 48,
    lthr: 172,
    threshold_pace_sec: 258,
  },
  lifetime: {
    total_distance_m: 3_420_000,
    total_activities: 318,
    total_moving_time_s: 1_060_000,
  },
  integration: {
    connected: true,
    last_sync_at: "2026-12-29T07:35:00Z",
    last_sync_status: "success",
  },
  ability: {
    vdot: 54.2,
    threshold_pace_sec: 258,
    vo2max: 56.4,
  },
  records: [
    { distance_label: "5K", best_time_s: 1122 },
    { distance_label: "10K", best_time_s: 2358 },
    { distance_label: "半程马拉松", best_time_s: 5110 },
    { distance_label: "全程马拉松", best_time_s: 11280 },
  ],
  coach_context: {
    readiness: {
      score: 82,
      band: "green",
      label: "状态良好",
      summary: "昨日恢复充分，HRV 处于个人基线高位，适合按计划执行高质量主课。",
    },
    recommendation: {
      action: "proceed",
      headline: "按原计划执行乳酸阈值跑",
      rationale: "睡眠 7h32m 且静息心率稳定，主课控制在 4'18\"–4'25\" 配速带内即可。",
    },
    recent_load: {
      weekly_distance_km: 38.4,
      weekly_target_km: 65,
      weekly_runs: 3,
      ctl: 58.2,
      atl: 61.5,
      tsb: -3.3,
      acwr: 1.06,
    },
    recovery_signals: {
      sleep_hours: 7.53,
      hrv: 65,
      resting_hr: 48,
    },
  },
  wellness_90d: Array.from({ length: 14 }, (_, i) => ({
    day: `2026-12-${String(16 + i).padStart(2, "0")}`,
    sleep_secs: 25500 + (i % 4) * 900,
    hrv: 58 + (i % 5) * 2,
    resting_hr: 47 + (i % 3),
  })),
  pmc_14d: Array.from({ length: 14 }, (_, i) => ({
    day: `2026-12-${String(16 + i).padStart(2, "0")}`,
    ctl: 54 + i * 0.35,
    atl: 56 + Math.sin(i * 0.6) * 6,
    tsb: -2 - Math.sin(i * 0.6) * 5,
    acwr: 1.04 + (i % 3) * 0.02,
  })),
  today_activities: [],
  today_events: [
    {
      id: "ev-today",
      scheduled_date: "2026-12-29",
      title: "乳酸阈值跑 3 × 10min",
      workout_type: "Threshold",
      target_distance_m: 12400,
      target_duration_s: 3720,
      target_tss: 86,
      prescription: {
        steps: [
          { phase: "热身", label: "轻松跑热身", duration_min: 15, target_pace: "5'20\"", target_hr: "135-145" },
          { phase: "主课", label: "3 × 10min 阈值间歇（休 2min）", duration_min: 34, target_pace: "4'18\"", target_hr: "168-174" },
          { phase: "放松", label: "慢跑冷身", duration_min: 10, target_pace: "5'30\"", target_hr: "<140" },
        ],
      },
    },
  ],
  goals: [
    { id: "g1", name: "2027 东京马拉松", target_date: "2027-02-09", distance_m: 42195, target_time_s: 10800, status: "active" },
  ],
  active_plan: {
    goal_name: "全程马拉松 3:00:00",
    current_phase: "提升期",
    week_index: 3,
    total_weeks: 5,
    target_distance_km: 65,
    target_runs: 5,
    target_strength: 2,
    phases: [
      { name: "基础期", status: "已完成 ✓", weeks: 4 },
      { name: "提升期", status: "第 3 / 5 周", weeks: 5 },
      { name: "专项期", status: "尚未开始", weeks: 4 },
      { name: "减量期", status: "尚未开始", weeks: 2 },
    ],
  },
  prediction: {
    predictions: [
      { distance_label: "5K", predicted_time_s: 1110 },
      { distance_label: "10K", predicted_time_s: 2310 },
      { distance_label: "半程马拉松", predicted_time_s: 5040 },
      { distance_label: "全程马拉松", predicted_time_s: 10920 },
    ],
  },
  shoes: [
    { id: "s1", name: "Nike Alphafly 3", distance_m: 248000, max_distance_m: 500000, retired: false },
    { id: "s2", name: "ASICS Superblast 2", distance_m: 620000, max_distance_m: 700000, retired: false },
  ],
  adjustments: {
    items: [
      {
        id: "adj-1",
        status: "pending",
        summary: "周四阈值课建议微调为有氧节奏跑",
        load_delta_pct: -12,
        changes: [
          { date: "2026-12-31", original_title: "阈值跑 14 km", proposed_title: "有氧节奏跑 10 km" },
        ],
      },
    ],
  },
};

export const MOCK_ACTIVITIES = [
  {
    id: "act-1",
    name: "6 × 1000m 间歇跑",
    sport_type: "Run",
    start_time: "2026-12-28T06:45:00Z",
    distance_m: 12300,
    moving_time_s: 3420,
    average_speed: 3.59,
    average_heartrate: 162,
    tss: 84,
    rpe: 7,
  },
  {
    id: "act-2",
    name: "下肢力量与核心稳定",
    sport_type: "Strength",
    start_time: "2026-12-27T18:10:00Z",
    distance_m: 0,
    moving_time_s: 2700,
    average_heartrate: 118,
    tss: 36,
    rpe: 6,
  },
];

export const MOCK_ANALYSIS = {
  classification: {
    primary_type: "vo2max_intervals",
    label: "6 × 1000m 间歇跑 · 执行质量 A-",
    summary: "前四组配速稳定在 3'58\"，后两组略有掉速但恢复段心率回落正常，有氧刺激充分。",
  },
};

export const MOCK_LAPS = [
  { lap_index: 1, distance_m: 2000, moving_time_s: 640, average_speed: 3.12, average_heartrate: 142 },
  { lap_index: 2, distance_m: 1000, moving_time_s: 238, average_speed: 4.2, average_heartrate: 171 },
  { lap_index: 3, distance_m: 1000, moving_time_s: 239, average_speed: 4.18, average_heartrate: 174 },
  { lap_index: 4, distance_m: 1000, moving_time_s: 241, average_speed: 4.15, average_heartrate: 176 },
  { lap_index: 5, distance_m: 1000, moving_time_s: 244, average_speed: 4.1, average_heartrate: 178 },
];
