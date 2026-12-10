export type Visibility = 'public' | 'private';
export type MemberRole = 'leader' | 'member';
export type MemberStatus = 'pending' | 'approved' | 'rejected';
export type BonusType = 'multiplier' | 'flat';

export interface Profile {
  id: string;
  username: string;
  full_name: string;
  avatar_url: string | null;
  bio: string;
  created_at: string;
}

export interface Championship {
  id: string;
  title: string;
  description: string;
  visibility: Visibility;
  invite_code: string;
  feed_enabled: boolean;
  leader_id: string;
  created_at: string;
}

export interface ChampionshipMember {
  id: string;
  championship_id: string;
  user_id: string;
  role: MemberRole;
  status: MemberStatus;
  joined_at: string;
}

export interface Category {
  id: string;
  championship_id: string;
  name: string;
  icon: string;
  points: number;
  created_at: string;
}

export interface Promotion {
  id: string;
  championship_id: string;
  title: string;
  category_id: string | null; // null = aplica-se a todas as categorias
  bonus_type: BonusType;
  bonus_value: number;
  starts_at: string;
  ends_at: string;
  created_at: string;
}

export interface ScoreLog {
  id: string;
  championship_id: string;
  user_id: string;
  total_points: number;
  note: string;
  occurred_at: string;
  created_at: string;
}

export interface ScoreLogItem {
  id: string;
  score_log_id: string;
  category_id: string | null;
  category_name: string;
  base_points: number;
  bonus_points: number;
}

// ============================================================================
// TIPOS COMPOSTOS (JOINS E VIEW MODELS DA APLICAÇÃO)
// ============================================================================

export interface MemberWithProfile extends ChampionshipMember {
  profile: Profile;
}

export interface ScoreLogWithDetails extends ScoreLog {
  profile: Profile;
  items: ScoreLogItem[];
}

export interface ChampionshipSummary extends Championship {
  member_count: number;
  my_role: MemberRole | null;
  my_status: MemberStatus | null;
  my_points: number;
  my_rank: number | null;
}

export interface RankingEntry {
  user_id: string;
  profile: Profile;
  role: MemberRole;
  total_points: number;
  checkins_count: number;
  unique_categories: number;
  rank: number;
}

export interface JoinByCodeResult {
  ok: boolean;
  championship_id?: string;
  status?: MemberStatus;
  message?: string;
  error?: string;
}