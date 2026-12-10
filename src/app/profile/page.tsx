'use client';

import { useEffect, useState, useCallback, useMemo } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { createClient } from '@/lib/supabase/client';
import {
  Championship,
  ChampionshipMember,
  Profile,
  ScoreLog,
  ScoreLogItem,
} from '@/types/database';
import {
  ArrowLeft,
  Trophy,
  Medal,
  Flame,
  Star,
  User,
  Edit3,
  Check,
  X,
  LogOut,
  Compass,
  Crown,
  Calendar,
  TrendingUp,
  Award,
} from 'lucide-react';

interface UserChampionshipStanding {
  championship: Championship;
  rank: number;
  points: number;
  totalMembers: number;
}

interface TopCategoryStat {
  name: string;
  count: number;
  totalPoints: number;
}

interface EnrichedUserLog extends ScoreLog {
  championshipTitle: string;
  items: ScoreLogItem[];
}

export default function ProfilePage() {
  const router = useRouter();
  const supabase = createClient();

  const [profile, setProfile] = useState<Profile | null>(null);
  const [email, setEmail] = useState<string>('');
  const [standings, setStandings] = useState<UserChampionshipStanding[]>([]);
  const [myLogs, setMyLogs] = useState<EnrichedUserLog[]>([]);
  const [myLogItems, setMyLogItems] = useState<ScoreLogItem[]>([]);

  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState(false);
  const [editFullName, setEditFullName] = useState('');
  const [editBio, setEditBio] = useState('');
  const [saving, setSaving] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState(false);

  const loadProfileData = useCallback(async () => {
    setLoading(true);
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      router.push('/login');
      return;
    }

    setEmail(user.email ?? '');

    const [profileRes, champsRes, membersRes, logsRes] = await Promise.all([
      supabase.from('profiles').select('*').eq('id', user.id).single(),
      supabase.from('championships').select('*'),
      supabase.from('championship_members').select('*'),
      supabase
        .from('score_logs')
        .select('*')
        .order('occurred_at', { ascending: false }),
    ]);

    if (profileRes.data) {
      const prof = profileRes.data as Profile;
      setProfile(prof);
      setEditFullName(prof.full_name);
      setEditBio(prof.bio ?? '');
    }

    const allChamps = (champsRes.data ?? []) as Championship[];
    const allMembers = (membersRes.data ?? []) as ChampionshipMember[];
    const allLogs = (logsRes.data ?? []) as ScoreLog[];

    const champsMap = new Map<string, Championship>();
    for (const c of allChamps) {
      champsMap.set(c.id, c);
    }

    // Campeonatos em que o usuário está aprovado
    const myApprovedMemberships = allMembers.filter(
      (m) => m.user_id === user.id && m.status === 'approved'
    );

    const computedStandings: UserChampionshipStanding[] = [];

    for (const membership of myApprovedMemberships) {
      const champ = champsMap.get(membership.championship_id);
      if (!champ) continue;

      const approvedMembers = allMembers.filter(
        (m) => m.championship_id === champ.id && m.status === 'approved'
      );
      const champLogs = allLogs.filter((l) => l.championship_id === champ.id);

      const pointsByUser = new Map<string, number>();
      for (const m of approvedMembers) {
        pointsByUser.set(m.user_id, 0);
      }
      for (const log of champLogs) {
        pointsByUser.set(
          log.user_id,
          (pointsByUser.get(log.user_id) ?? 0) + log.total_points
        );
      }

      const sorted = Array.from(pointsByUser.entries()).sort(
        (a, b) => b[1] - a[1]
      );
      const rankIdx = sorted.findIndex(([uid]) => uid === user.id);

      computedStandings.push({
        championship: champ,
        rank: rankIdx >= 0 ? rankIdx + 1 : approvedMembers.length,
        points: pointsByUser.get(user.id) ?? 0,
        totalMembers: approvedMembers.length,
      });
    }

    computedStandings.sort((a, b) => a.rank - b.rank || b.points - a.points);
    setStandings(computedStandings);

    // Logs individuais do usuário atual
    const userLogs = allLogs.filter((l) => l.user_id === user.id);
    const userLogIds = userLogs.map((l) => l.id);

    let items: ScoreLogItem[] = [];
    if (userLogIds.length > 0) {
      const { data: itemsData } = await supabase
        .from('score_log_items')
        .select('*')
        .in('score_log_id', userLogIds);
      items = (itemsData ?? []) as ScoreLogItem[];
    }

    setMyLogItems(items);

    const itemsByLog = new Map<string, ScoreLogItem[]>();
    for (const item of items) {
      const arr = itemsByLog.get(item.score_log_id) ?? [];
      arr.push(item);
      itemsByLog.set(item.score_log_id, arr);
    }

    const enriched: EnrichedUserLog[] = userLogs.map((log) => ({
      ...log,
      championshipTitle:
        champsMap.get(log.championship_id)?.title ?? 'Campeonato',
      items: itemsByLog.get(log.id) ?? [],
    }));

    setMyLogs(enriched);
    setLoading(false);
  }, [router, supabase]);

  useEffect(() => {
    loadProfileData();
  }, [loadProfileData]);

  const totalPlatformPoints = useMemo(
    () => myLogs.reduce((acc, log) => acc + log.total_points, 0),
    [myLogs]
  );

  const goldTrophies = useMemo(
    () => standings.filter((s) => s.rank === 1 && s.points > 0).length,
    [standings]
  );

  const podiumMedals = useMemo(
    () => standings.filter((s) => s.rank <= 3 && s.points > 0).length,
    [standings]
  );

  const topCategories = useMemo<TopCategoryStat[]>(() => {
    const map = new Map<string, { count: number; totalPoints: number }>();

    for (const item of myLogItems) {
      const current = map.get(item.category_name) ?? {
        count: 0,
        totalPoints: 0,
      };
      current.count += 1;
      current.totalPoints += item.base_points + item.bonus_points;
      map.set(item.category_name, current);
    }

    return Array.from(map.entries())
      .map(([name, data]) => ({
        name,
        count: data.count,
        totalPoints: data.totalPoints,
      }))
      .sort((a, b) => b.totalPoints - a.totalPoints || b.count - a.count)
      .slice(0, 6);
  }, [myLogItems]);

  async function handleSaveProfile(e: React.FormEvent) {
    e.preventDefault();
    if (!profile || !editFullName.trim()) return;

    setSaving(true);
    const { error } = await supabase
      .from('profiles')
      .update({
        full_name: editFullName.trim(),
        bio: editBio.trim(),
      })
      .eq('id', profile.id);

    setSaving(false);

    if (!error) {
      setProfile({
        ...profile,
        full_name: editFullName.trim(),
        bio: editBio.trim(),
      });
      setEditing(false);
      setSaveSuccess(true);
      setTimeout(() => setSaveSuccess(false), 3000);
    }
  }

  async function handleLogout() {
    await supabase.auth.signOut();
    router.push('/login');
    router.refresh();
  }

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-950 text-slate-100 p-4 max-w-4xl mx-auto space-y-4">
        <div className="h-14 rounded-2xl bg-slate-900 animate-pulse" />
        <div className="h-44 rounded-3xl bg-slate-900 animate-pulse" />
        <div className="h-64 rounded-3xl bg-slate-900 animate-pulse" />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 pb-24 md:pb-12">
      {/* Header */}
      <header className="sticky top-0 z-30 bg-slate-950/90 backdrop-blur-xl border-b border-slate-800/80">
        <div className="max-w-4xl mx-auto px-4 h-16 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <Link
              href="/"
              className="p-2 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-800 text-slate-300"
            >
              <ArrowLeft className="w-4 h-4" />
            </Link>
            <h1 className="text-lg font-extrabold text-white">Meu Perfil</h1>
          </div>

          <button
            onClick={handleLogout}
            className="px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-rose-500/15 border border-slate-800 hover:border-rose-500/30 text-slate-300 hover:text-rose-400 text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            Sair
          </button>
        </div>
      </header>

      <main className="max-w-4xl mx-auto px-4 pt-6 space-y-6">
        {saveSuccess && (
          <div className="px-4 py-3 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-xs font-semibold flex items-center gap-2">
            <Check className="w-4 h-4" /> Perfil atualizado com sucesso!
          </div>
        )}

        {/* Card Principal do Jogador */}
        <section className="rounded-3xl bg-gradient-to-br from-slate-900 via-slate-900 to-purple-950/30 border border-slate-800 p-6">
          {!editing ? (
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-5">
              <div className="flex items-center gap-4">
                <div className="h-16 w-16 sm:h-20 sm:w-20 rounded-3xl bg-gradient-to-br from-purple-600 to-indigo-600 flex items-center justify-center text-2xl sm:text-3xl font-extrabold text-white shadow-lg shadow-purple-600/25 shrink-0">
                  {profile?.full_name?.[0]?.toUpperCase() ?? 'J'}
                </div>

                <div className="space-y-1">
                  <h2 className="text-xl sm:text-2xl font-extrabold text-white">
                    {profile?.full_name}
                  </h2>
                  <p className="text-xs font-mono text-purple-300">
                    @{profile?.username} • {email}
                  </p>
                  <p className="text-sm text-slate-300 pt-1">
                    {profile?.bio || 'Nenhuma bio adicionada ainda.'}
                  </p>
                </div>
              </div>

              <button
                onClick={() => setEditing(true)}
                className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-semibold text-white flex items-center gap-1.5 self-start cursor-pointer"
              >
                <Edit3 className="w-3.5 h-3.5 text-purple-400" />
                Editar Perfil
              </button>
            </div>
          ) : (
            <form onSubmit={handleSaveProfile} className="space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-base font-bold text-white">
                  Editar Informações
                </h3>
                <button
                  type="button"
                  onClick={() => setEditing(false)}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-white"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-400 mb-1">
                  Nome ou Apelido
                </label>
                <input
                  type="text"
                  required
                  value={editFullName}
                  onChange={(e) => setEditFullName(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-sm text-white focus:outline-none focus:border-purple-500"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-400 mb-1">
                  Bio curta
                </label>
                <textarea
                  rows={2}
                  maxLength={160}
                  value={editBio}
                  onChange={(e) => setEditBio(e.target.value)}
                  placeholder="Conte um pouco sobre seu estilo de jogo..."
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-sm text-white focus:outline-none focus:border-purple-500"
                />
              </div>

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEditing(false)}
                  className="px-4 py-2 rounded-xl bg-slate-800 text-slate-300 text-xs font-semibold cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 rounded-xl bg-purple-600 hover:bg-purple-500 text-white text-xs font-bold cursor-pointer"
                >
                  {saving ? 'Salvando...' : 'Salvar Perfil'}
                </button>
              </div>
            </form>
          )}
        </section>

        {/* Painel de Estatísticas Pessoais Agregadas */}
        <section className="grid grid-cols-2 sm:grid-cols-4 gap-3.5">
          <div className="rounded-2xl bg-slate-900 border border-slate-800 p-4">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-emerald-400">
              <Flame className="w-4 h-4" /> Pontos Totais
            </div>
            <p className="text-2xl font-extrabold text-white mt-2">
              {totalPlatformPoints}
            </p>
            <p className="text-[11px] text-slate-400 mt-0.5">
              Em {myLogs.length} {myLogs.length === 1 ? 'registro' : 'registros'}
            </p>
          </div>

          <div className="rounded-2xl bg-slate-900 border border-slate-800 p-4">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-purple-400">
              <Trophy className="w-4 h-4" /> Campeonatos
            </div>
            <p className="text-2xl font-extrabold text-white mt-2">
              {standings.length}
            </p>
            <p className="text-[11px] text-slate-400 mt-0.5">
              Participações ativas
            </p>
          </div>

          <div className="rounded-2xl bg-slate-900 border border-slate-800 p-4">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-400">
              <Crown className="w-4 h-4" /> Lideranças (1º)
            </div>
            <p className="text-2xl font-extrabold text-white mt-2">
              {goldTrophies}
            </p>
            <p className="text-[11px] text-slate-400 mt-0.5">
              Troféus de ouro
            </p>
          </div>

          <div className="rounded-2xl bg-slate-900 border border-slate-800 p-4">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-sky-400">
              <Medal className="w-4 h-4" /> Pódios Top 3
            </div>
            <p className="text-2xl font-extrabold text-white mt-2">
              {podiumMedals}
            </p>
            <p className="text-[11px] text-slate-400 mt-0.5">
              Entre os 3 melhores
            </p>
          </div>
        </section>

        {/* Sala de Troféus e Posições nos Campeonatos */}
        <section className="rounded-3xl bg-slate-900/90 border border-slate-800 p-5 space-y-4">
          <h3 className="text-base font-bold text-white flex items-center gap-2">
            <Award className="w-4 h-4 text-amber-400" />
            Desempenho por Campeonato
          </h3>

          {standings.length === 0 ? (
            <p className="text-xs text-slate-400">
              Você ainda não participa de nenhum campeonato.
            </p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {standings.map((item) => {
                const isFirst = item.rank === 1 && item.points > 0;
                const isPodium = item.rank <= 3 && item.points > 0;
                return (
                  <Link
                    key={item.championship.id}
                    href={`/championship/${item.championship.id}`}
                    className="p-4 rounded-2xl bg-slate-950 hover:bg-slate-950/70 border border-slate-800 hover:border-purple-500/40 flex items-center justify-between gap-3 transition-colors"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-white truncate">
                        {item.championship.title}
                      </p>
                      <p className="text-xs text-slate-400 mt-0.5">
                        {item.points} pts • {item.totalMembers}{' '}
                        {item.totalMembers === 1 ? 'jogador' : 'jogadores'}
                      </p>
                    </div>

                    <div
                      className={`px-3 py-1.5 rounded-xl text-xs font-extrabold shrink-0 flex items-center gap-1 ${
                        isFirst
                          ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                          : isPodium
                          ? 'bg-purple-500/20 text-purple-300 border border-purple-500/30'
                          : 'bg-slate-900 text-slate-400 border border-slate-800'
                      }`}
                    >
                      {isFirst && <Crown className="w-3.5 h-3.5" />}
                      {item.rank}º lugar
                    </div>
                  </Link>
                );
              })}
            </div>
          )}
        </section>

        {/* Características Mais Pontuadas pelo Usuário */}
        <section className="rounded-3xl bg-slate-900/90 border border-slate-800 p-5 space-y-4">
          <h3 className="text-base font-bold text-white flex items-center gap-2">
            <Star className="w-4 h-4 text-emerald-400" />
            Suas Características Mais Pontuadas
          </h3>

          {topCategories.length === 0 ? (
            <p className="text-xs text-slate-400">
              Registre pontos nos campeonatos para ver suas especialidades aqui.
            </p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {topCategories.map((cat) => (
                <div
                  key={cat.name}
                  className="px-4 py-3 rounded-2xl bg-slate-950 border border-slate-800 flex items-center justify-between text-xs sm:text-sm"
                >
                  <div>
                    <p className="font-bold text-white">{cat.name}</p>
                    <p className="text-[11px] text-slate-400">
                      Conquistada {cat.count}x
                    </p>
                  </div>
                  <span className="font-extrabold text-emerald-400">
                    +{cat.totalPoints} pts
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Histórico Recente de Check-ins */}
        <section className="rounded-3xl bg-slate-900/90 border border-slate-800 p-5 space-y-4">
          <h3 className="text-base font-bold text-white flex items-center gap-2">
            <TrendingUp className="w-4 h-4 text-purple-400" />
            Histórico Recente de Pontuação
          </h3>

          {myLogs.length === 0 ? (
            <p className="text-xs text-slate-400">
              Nenhum check-in realizado até o momento.
            </p>
          ) : (
            <div className="space-y-2.5">
              {myLogs.slice(0, 8).map((log) => (
                <div
                  key={log.id}
                  className="p-3.5 rounded-2xl bg-slate-950 border border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                >
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-bold text-purple-300">
                        {log.championshipTitle}
                      </span>
                      <span className="text-[11px] text-slate-500 flex items-center gap-1">
                        <Calendar className="w-3 h-3" />
                        {new Date(log.occurred_at).toLocaleDateString('pt-BR')}
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {log.items.map((item) => (
                        <span
                          key={item.id}
                          className="text-[11px] px-2 py-0.5 rounded bg-slate-900 text-slate-300 border border-slate-800"
                        >
                          {item.category_name}
                        </span>
                      ))}
                    </div>
                  </div>

                  <span className="text-xs font-extrabold text-emerald-400 self-start sm:self-center">
                    +{log.total_points} pts
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>
      </main>

      {/* Navegação Inferior Mobile */}
      <nav className="md:hidden fixed bottom-0 inset-x-0 z-30 bg-slate-950/95 backdrop-blur-xl border-t border-slate-800 px-6 py-2.5 flex items-center justify-around">
        <Link
          href="/"
          className="flex flex-col items-center gap-1 text-xs font-medium text-slate-500 hover:text-slate-300"
        >
          <Trophy className="w-5 h-5" />
          Início
        </Link>

        <Link
          href="/"
          className="flex flex-col items-center gap-1 text-xs font-medium text-slate-500 hover:text-slate-300"
        >
          <Compass className="w-5 h-5" />
          Explorar
        </Link>

        <Link
          href="/profile"
          className="flex flex-col items-center gap-1 text-xs font-medium text-purple-400"
        >
          <User className="w-5 h-5" />
          Perfil
        </Link>
      </nav>
    </div>
  );
}