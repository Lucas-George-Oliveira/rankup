import {
  Category,
  MemberWithProfile,
  Promotion,
  RankingEntry,
  ScoreLogWithDetails,
} from '@/types/database';

export interface CalculatedItem {
  category_id: string;
  category_name: string;
  icon: string;
  base_points: number;
  bonus_points: number;
  final_points: number;
  applied_promotions: string[];
}

export interface CheckinCalculation {
  items: CalculatedItem[];
  total_base: number;
  total_bonus: number;
  total_points: number;
}

export interface TimelineSeries {
  user_id: string;
  name: string;
  color: string;
  pointsByDate: number[];
}

export interface ChampionshipStats {
  weeklyLeader: { name: string; points: number; avatar_url: string | null } | null;
  monthlyLeader: { name: string; points: number; avatar_url: string | null } | null;
  mostVariety: { name: string; count: number; avatar_url: string | null } | null;
  mostFrequentCategory: { name: string; count: number } | null;
  timelineDates: string[];
  timelineSeries: TimelineSeries[];
}

const CHART_COLORS = ['#a855f7', '#10b981', '#f97316', '#38bdf8', '#f43f5e'];

/**
 * Filtra apenas promoções vigentes na data/hora informada.
 */
export function getActivePromotions(
  promotions: Promotion[],
  referenceDate: Date = new Date()
): Promotion[] {
  const refTime = referenceDate.getTime();
  return promotions.filter((promo) => {
    const start = new Date(promo.starts_at).getTime();
    const end = new Date(promo.ends_at).getTime();
    return start <= refTime && refTime <= end;
  });
}

/**
 * Formata o tempo restante de uma promoção para exibição em tempo real.
 */
export function formatCountdown(endsAt: string, nowMs: number = Date.now()): string {
  const diff = new Date(endsAt).getTime() - nowMs;
  if (diff <= 0) return 'Encerrada';

  const totalSeconds = Math.floor(diff / 1000);
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  if (days > 0) {
    return `${days}d ${hours}h ${minutes}m`;
  }
  return `${String(hours).padStart(2, '0')}h ${String(minutes).padStart(2, '0')}m ${String(seconds).padStart(2, '0')}s`;
}

/**
 * Calcula pontos base, bônus de promoções ativas e total final de um check-in.
 */
export function calculateCheckinScore(
  selectedCategories: Category[],
  promotions: Promotion[],
  referenceDate: Date = new Date()
): CheckinCalculation {
  const activePromos = getActivePromotions(promotions, referenceDate);

  const items: CalculatedItem[] = selectedCategories.map((category) => {
    const applicable = activePromos.filter(
      (promo) => promo.category_id === null || promo.category_id === category.id
    );

    let bonusPoints = 0;
    const appliedPromotions: string[] = [];

    for (const promo of applicable) {
      const val = Number(promo.bonus_value);
      if (promo.bonus_type === 'multiplier' && val > 1) {
        bonusPoints += Math.round(category.points * (val - 1));
        appliedPromotions.push(`${promo.title} (${val}x)`);
      } else if (promo.bonus_type === 'flat' && val > 0) {
        bonusPoints += Math.round(val);
        appliedPromotions.push(`${promo.title} (+${val})`);
      }
    }

    return {
      category_id: category.id,
      category_name: category.name,
      icon: category.icon,
      base_points: category.points,
      bonus_points: bonusPoints,
      final_points: category.points + bonusPoints,
      applied_promotions: appliedPromotions,
    };
  });

  const total_base = items.reduce((acc, item) => acc + item.base_points, 0);
  const total_bonus = items.reduce((acc, item) => acc + item.bonus_points, 0);

  return {
    items,
    total_base,
    total_bonus,
    total_points: total_base + total_bonus,
  };
}

/**
 * Consolida membros aprovados e logs para gerar o ranking ordenado.
 */
export function buildChampionshipRanking(
  members: MemberWithProfile[],
  logs: ScoreLogWithDetails[]
): RankingEntry[] {
  const approvedMembers = members.filter((m) => m.status === 'approved');

  const statsMap = new Map<
    string,
    { points: number; checkins: number; categories: Set<string> }
  >();

  for (const member of approvedMembers) {
    statsMap.set(member.user_id, {
      points: 0,
      checkins: 0,
      categories: new Set<string>(),
    });
  }

  for (const log of logs) {
    const entry = statsMap.get(log.user_id);
    if (!entry) continue;
    entry.points += log.total_points;
    entry.checkins += 1;
    for (const item of log.items) {
      entry.categories.add(item.category_name);
    }
  }

  const sorted = approvedMembers
    .map((member) => {
      const data = statsMap.get(member.user_id) ?? {
        points: 0,
        checkins: 0,
        categories: new Set<string>(),
      };

      return {
        user_id: member.user_id,
        profile: member.profile,
        role: member.role,
        total_points: data.points,
        checkins_count: data.checkins,
        unique_categories: data.categories.size,
        rank: 0,
      };
    })
    .sort((a, b) => {
      if (b.total_points !== a.total_points) return b.total_points - a.total_points;
      return b.checkins_count - a.checkins_count;
    });

  return sorted.map((item, index) => ({
    ...item,
    rank: index + 1,
  }));
}

/**
 * Calcula os destaques automáticos e a série temporal para a aba de Estatísticas.
 */
export function computeChampionshipStats(
  logs: ScoreLogWithDetails[],
  ranking: RankingEntry[]
): ChampionshipStats {
  const now = Date.now();
  const sevenDaysAgo = now - 7 * 24 * 60 * 60 * 1000;
  const thirtyDaysAgo = now - 30 * 24 * 60 * 60 * 1000;

  const weeklyScores = new Map<string, number>();
  const monthlyScores = new Map<string, number>();
  const categoryFrequency = new Map<string, number>();
  const profileMap = new Map<string, { name: string; avatar_url: string | null }>();

  for (const entry of ranking) {
    profileMap.set(entry.user_id, {
      name: entry.profile.full_name,
      avatar_url: entry.profile.avatar_url,
    });
  }

  for (const log of logs) {
    const logTime = new Date(log.occurred_at).getTime();

    if (!profileMap.has(log.user_id)) {
      profileMap.set(log.user_id, {
        name: log.profile.full_name,
        avatar_url: log.profile.avatar_url,
      });
    }

    if (logTime >= sevenDaysAgo) {
      weeklyScores.set(log.user_id, (weeklyScores.get(log.user_id) ?? 0) + log.total_points);
    }

    if (logTime >= thirtyDaysAgo) {
      monthlyScores.set(log.user_id, (monthlyScores.get(log.user_id) ?? 0) + log.total_points);
    }

    for (const item of log.items) {
      categoryFrequency.set(
        item.category_name,
        (categoryFrequency.get(item.category_name) ?? 0) + 1
      );
    }
  }

  const getTopFromMap = (map: Map<string, number>) => {
    let bestUserId: string | null = null;
    let bestPoints = 0;

    for (const [userId, points] of map.entries()) {
      if (points > bestPoints) {
        bestPoints = points;
        bestUserId = userId;
      }
    }

    if (!bestUserId) return null;
    const prof = profileMap.get(bestUserId);
    return {
      name: prof?.name ?? 'Participante',
      points: bestPoints,
      avatar_url: prof?.avatar_url ?? null,
    };
  };

  // Maior variedade de características
  const sortedByVariety = [...ranking]
    .filter((r) => r.unique_categories > 0)
    .sort((a, b) => b.unique_categories - a.unique_categories);

  const mostVariety =
    sortedByVariety.length > 0
      ? {
          name: sortedByVariety[0].profile.full_name,
          count: sortedByVariety[0].unique_categories,
          avatar_url: sortedByVariety[0].profile.avatar_url,
        }
      : null;

  // Característica mais frequente
  let mostFrequentCategory: { name: string; count: number } | null = null;
  for (const [name, count] of categoryFrequency.entries()) {
    if (!mostFrequentCategory || count > mostFrequentCategory.count) {
      mostFrequentCategory = { name, count };
    }
  }

  // Evolução acumulada ao longo do tempo (Top 5 jogadores)
  const chronologicalLogs = [...logs].sort(
    (a, b) => new Date(a.occurred_at).getTime() - new Date(b.occurred_at).getTime()
  );

  const uniqueDates = Array.from(
    new Set(
      chronologicalLogs.map((l) =>
        new Date(l.occurred_at).toLocaleDateString('pt-BR', {
          day: '2-digit',
          month: '2-digit',
        })
      )
    )
  ).slice(-10);

  const topPlayers = ranking.slice(0, 5);
  const timelineSeries: TimelineSeries[] = topPlayers.map((player, idx) => {
    let cumulative = 0;
    const pointsByDate = uniqueDates.map((dateStr) => {
      const dayGain = chronologicalLogs
        .filter((l) => {
          const d = new Date(l.occurred_at).toLocaleDateString('pt-BR', {
            day: '2-digit',
            month: '2-digit',
          });
          return l.user_id === player.user_id && d === dateStr;
        })
        .reduce((sum, l) => sum + l.total_points, 0);

      cumulative += dayGain;
      return cumulative;
    });

    return {
      user_id: player.user_id,
      name: player.profile.full_name.split(' ')[0],
      color: CHART_COLORS[idx % CHART_COLORS.length],
      pointsByDate,
    };
  });

  return {
    weeklyLeader: getTopFromMap(weeklyScores),
    monthlyLeader: getTopFromMap(monthlyScores),
    mostVariety,
    mostFrequentCategory,
    timelineDates: uniqueDates,
    timelineSeries,
  };
}