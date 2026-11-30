/** 活动基础字段类术语（距离/配速/睡眠/体重等） */
export const TERMS_ACTIVITY = {
  CADENCE: {
    label: "步频 (Cadence)",
    explanation: {
      summary: "跑步每分钟步数或骑行每分钟踏频。",
      reference: "跑步 spm · 骑行 rpm",
      note: "动作经济性和节奏稳定性的重要指标。"
    },
  },
  ELEVATION_GAIN: {
    label: "爬升 (Elevation Gain)",
    explanation: {
      summary: "活动累计上升高度。",
      reference: "单位 m",
      note: "反映路线起伏带来的额外负荷。"
    },
  },
  DISTANCE: {
    label: "距离 (Distance)",
    explanation: {
      summary: "活动完成的路线长度。",
      reference: "单位 km",
      note: "配速、训练量和比赛预测的基础。"
    },
  },
  DURATION: {
    label: "时长 (Duration)",
    explanation: {
      summary: "从开始到结束的训练时间。",
      reference: "单位 h:m:s",
      note: "耐力刺激和恢复需求的重要输入。"
    },
  },
  PACE: {
    label: "配速 (Pace)",
    explanation: {
      summary: "每完成 1 公里所需时间。",
      reference: "单位 min/km",
      note: "跑步训练中最直观的指标。"
    },
  },
  SLEEP_DURATION: {
    label: "睡眠时长 (Sleep Duration)",
    explanation: {
      summary: "夜间总睡眠时间。",
      reference: "单位 h:m",
      note: "恢复评分和训练建议的重要背景。"
    },
  },
  BODY_WEIGHT: {
    label: "体重 (Body Weight)",
    explanation: {
      summary: "身体质量。",
      reference: "单位 kg",
      note: "功率体重比、恢复趋势和长期健康观察。"
    },
  },
  GAP: {
    label: "GAP (Grade Adjusted Pace)",
    explanation: {
      summary: "坡度修正配速 —— 将上坡/下坡配速换算为平地等效配速。",
      reference: "单位 min/km",
      note: "跑步负荷的科学修正指标。"
    },
  },
  NGP: {
    label: "NGP (Normalized Graded Pace)",
    explanation: {
      summary: "4 次方平滑的 GAP，捕捉变速跑的代谢应变。",
      reference: "单位 min/km",
      note: "跑步功率的直接模拟。"
    },
  },
  POLARIZATION_80_20: {
    label: "80/20 有氧极化比",
    explanation: {
      summary: "近 28 天有氧基础与恢复（Z1–Z2）跑量占总跑步时长比例。",
      reference: "理想区间 ≥ 75%（80/20 法则）",
      note: "保留充足轻松跑能打牢线粒体有氧底座，同时减少伤病风险。",
    },
  },
  KINETIC_CHAIN_14D: {
    label: "14 天跑者动力链",
    explanation: {
      summary: "近 14 天针对髋臀、腘绳、股四头、小腿跟腱与核心抗旋 5 条跑者关键链条的有效训练组数。",
      reference: "5 条动力链均达到最低有效刺激组数即平衡",
      note: "跑步经济性与防伤并重，某条链明显偏弱时需优先补强。",
    },
  },
} as const;
