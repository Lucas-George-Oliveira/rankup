'use client';

import { useEffect, useState, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { createClient } from '@/lib/supabase/client';
import {
  Championship,
  ChampionshipMember,
  ChampionshipSummary,
  JoinByCodeResult,
  Profile,
  Visibility,
} from '@/types/database';
import {
  Trophy,
  Plus,
  Compass,
  KeyRound,
  Users,
  Crown,
  Lock,
  Globe,
  LogOut,
  User,
  Sparkles,
  Trash2,
  ArrowRight,
  X,
  CheckCircle2,
  Clock,
  Flame,
} from 'lucide-react';

interface DraftCategory {
  icon: string;
  name: string;
  points: number;
}

const EMOJI_PRESETS = ['🔥', '⭐', '💎', '⚡', '🎯', '🏆', '🍻', '🎭', '👑', '🚀'];

export default function DashboardPage() {
  const router = useRouter();
  const supabase = createClient();

  const [profile, setProfile] = useState<Profile | null>(null);
  const [myChampionships, setMyChampionships] = useState<ChampionshipSummary[]>([]);
  const [publicChampionships, setPublicChampionships] = useState<ChampionshipSummary[]>([]);
  const [pendingCount, setPendingCount] = useState(0);

  const [activeTab, setActiveTab] = useState<'mine' | 'explore'>('mine');
  const [loading, setLoading] = useState(true);
  const [joiningId, setJoiningId] = useState<string | null>(null);

  // Modal: Entrar via Código
  const [showCodeModal, setShowCodeModal] = useState(false);
  const [inviteCode, setInviteCode] = useState('');
  const [codeLoading, setCodeLoading] = useState(false);
  const [codeFeedback, setCodeFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  // Modal: Criar Campeonato
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [visibility, setVisibility] = useState<Visibility>('private');
  const [feedEnabled, setFeedEnabled] = useState(true);
  const [draftCategories, setDraftCategories] = useState<DraftCategory[]>([
    { icon: '🔥', name: 'Característica Rara', points: 5 },
    { icon: '⭐', name: 'Conquista Padrão', points: 3 },
    { icon: '⚡', name: 'Bônus Extra', points: 2 },
  ]);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      router.push('/login');
      return;
    }

    const [profileRes, champsRes, membersRes, logsRes] = await Promise.all([
      supabase.from('profiles').select('*').eq('id', user.id).single(),
      supabase
        .from('championships')
        .select('*')
        .order('created_at', { ascending: false }),
      supabase.from('championship_members').select('*'),
      supabase.from('score_logs').select('championship_id, user_id, total_points'),
    ]);

    if (profileRes.data) {
      setProfile(profileRes.data as Profile);
    }

    const allChamps = (champsRes.data ?? []) as Championship[];
    const allMembers = (membersRes.data ?? []) as ChampionshipMember[];
    const allLogs = (logsRes.data ?? []) as {
      championship_id: string;
      user_id: string;
      total_points: number;
    }[];

    // Conta solicitações pendentes do usuário atual
    const myPending = allMembers.filter(
      (m) => m.user_id === user.id && m.status === 'pending'
    );
    setPendingCount(myPending.length);

    const summaries: ChampionshipSummary[] = allChamps.map((champ) => {
      const champMembers = allMembers.filter(
        (m) => m.championship_id === champ.id && m.status === 'approved'
      );
      const myMembership = allMembers.find(
        (m) => m.championship_id === champ.id && m.user_id === user.id
      );

      // Calcula pontos e ranking do usuário dentro deste campeonato
      const champLogs = allLogs.filter((l) => l.championship_id === champ.id);
      const pointsByUser = new Map<string, number>();

      for (const m of champMembers) {
        pointsByUser.set(m.user_id, 0);
      }
      for (const log of champLogs) {
        pointsByUser.set(
          log.user_id,
          (pointsByUser.get(log.user_id) ?? 0) + log.total_points
        );
      }

      const sortedUsers = Array.from(pointsByUser.entries()).sort(
        (a, b) => b[1] - a[1]
      );
      const myIndex = sortedUsers.findIndex(([uid]) => uid === user.id);
      const myPoints = pointsByUser.get(user.id) ?? 0;

      return {
        ...champ,
        member_count: champMembers.length,
        my_role: myMembership?.role ?? null,
        my_status: myMembership?.status ?? null,
        my_points: myPoints,
        my_rank: myIndex >= 0 ? myIndex + 1 : null,
      };
    });

    setMyChampionships(summaries.filter((c) => c.my_status === 'approved'));
    setPublicChampionships(summaries.filter((c) => c.visibility === 'public'));
    setLoading(false);
  }, [router, supabase]);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  async function handleLogout() {
    await supabase.auth.signOut();
    router.push('/login');
    router.refresh();
  }

  async function handleJoinPublic(championshipId: string) {
    if (!profile) return;
    setJoiningId(championshipId);

    const { error } = await supabase.from('championship_members').insert({
      championship_id: championshipId,
      user_id: profile.id,
      role: 'member',
      status: 'approved',
    });

    setJoiningId(null);

    if (!error) {
      router.push(`/championship/${championshipId}`);
    }
  }

  async function handleJoinByCode(e: React.FormEvent) {
    e.preventDefault();
    if (!inviteCode.trim()) return;

    setCodeLoading(true);
    setCodeFeedback(null);

    const { data, error } = await supabase.rpc('join_championship_by_code', {
      p_code: inviteCode.trim(),
    });

    setCodeLoading(false);

    if (error) {
      setCodeFeedback({ type: 'error', text: 'Erro ao validar o código.' });
      return;
    }

    const result = data as JoinByCodeResult;
    if (!result.ok) {
      setCodeFeedback({
        type: 'error',
        text: result.error ?? 'Código inválido.',
      });
      return;
    }

    if (result.status === 'approved' && result.championship_id) {
      setShowCodeModal(false);
      setInviteCode('');
      router.push(`/championship/${result.championship_id}`);
    } else {
      setCodeFeedback({
        type: 'success',
        text: result.message ?? 'Solicitação enviada ao Líder!',
      });
      setInviteCode('');
      loadDashboard();
    }
  }

  function addDraftCategory() {
    const nextEmoji = EMOJI_PRESETS[draftCategories.length % EMOJI_PRESETS.length];
    setDraftCategories([
      ...draftCategories,
      { icon: nextEmoji, name: '', points: 1 },
    ]);
  }

  function updateDraftCategory(
    index: number,
    field: keyof DraftCategory,
    value: string | number
  ) {
    setDraftCategories((prev) =>
      prev.map((item, idx) => (idx === index ? { ...item, [field]: value } : item))
    );
  }

  function removeDraftCategory(index: number) {
    if (draftCategories.length <= 1) return;
    setDraftCategories((prev) => prev.filter((_, idx) => idx !== index));
  }

  async function handleCreateChampionship(e: React.FormEvent) {
    e.preventDefault();
    if (!profile) return;

    const validCategories = draftCategories.filter(
      (c) => c.name.trim().length > 0 && Number(c.points) !== 0
    );

    if (!title.trim()) {
      setCreateError('Dê um nome ao campeonato.');
      return;
    }
    if (validCategories.length === 0) {
      setCreateError('Adicione pelo menos uma categoria com nome e pontos.');
      return;
    }

    setCreating(true);
    setCreateError(null);

    const { data: newChamp, error: champError } = await supabase
      .from('championships')
      .insert({
        title: title.trim(),
        description: description.trim(),
        visibility,
        feed_enabled: feedEnabled,
        leader_id: profile.id,
      })
      .select()
      .single();

    if (champError || !newChamp) {
      setCreateError('Não foi possível criar o campeonato. Tente novamente.');
      setCreating(false);
      return;
    }

    const categoriesPayload = validCategories.map((cat) => ({
      championship_id: newChamp.id,
      name: cat.name.trim(),
      icon: cat.icon.trim() || '⭐',
      points: Number(cat.points),
    }));

    const { error: catError } = await supabase
      .from('categories')
      .insert(categoriesPayload);

    setCreating(false);

    if (catError) {
      setCreateError('Campeonato criado, mas houve erro ao salvar as categorias.');
      return;
    }

    setShowCreateModal(false);
    router.push(`/championship/${newChamp.id}`);
  }

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 pb-24 md:pb-12">
      {/* Top Navbar */}
      <header className="sticky top-0 z-30 bg-slate-950/85 backdrop-blur-xl border-b border-slate-800/80">
        <div className="max-w-5xl mx-auto px-4 h-16 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="h-9 w-9 rounded-xl bg-gradient-to-br from-purple-600 to-indigo-600 flex items-center justify-center shadow-md shadow-purple-600/25">
              <Trophy className="w-5 h-5 text-white" />
            </div>
            <span className="font-extrabold text-xl tracking-tight text-white">
              RankUp
            </span>
          </div>

          <div className="flex items-center gap-2 sm:gap-3">
            <Link
              href="/profile"
              className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-800 transition-colors"
            >
              <div className="h-6 w-6 rounded-full bg-purple-600/30 border border-purple-500/40 flex items-center justify-center text-xs font-bold text-purple-300">
                {profile?.full_name?.[0]?.toUpperCase() ?? <User className="w-3.5 h-3.5" />}
              </div>
              <span className="text-xs sm:text-sm font-medium text-slate-200 max-w-[110px] truncate">
                {profile?.full_name?.split(' ')[0] ?? 'Perfil'}
              </span>
            </Link>

            <button
              onClick={handleLogout}
              title="Sair da conta"
              className="p-2 rounded-xl bg-slate-900 hover:bg-rose-500/15 border border-slate-800 hover:border-rose-500/30 text-slate-400 hover:text-rose-400 transition-colors cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-4 pt-6 space-y-6">
        {/* Banner de Boas-vindas + Ações Rápidas */}
        <section className="rounded-3xl bg-gradient-to-br from-slate-900 via-slate-900 to-purple-950/40 border border-slate-800 p-5 sm:p-7 flex flex-col sm:flex-row sm:items-center justify-between gap-5">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-purple-400 flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5" />
              Arena de Pontuação
            </p>
            <h1 className="text-2xl sm:text-3xl font-extrabold text-white mt-1">
              Olá, {profile?.full_name?.split(' ')[0] ?? 'competidor'}!
            </h1>
            <p className="text-sm text-slate-400 mt-1">
              Crie seu campeonato, convide os amigos ou registre novas conquistas.
            </p>
          </div>

          <div className="flex flex-wrap sm:flex-nowrap items-center gap-2.5">
            <button
              onClick={() => {
                setCodeFeedback(null);
                setShowCodeModal(true);
              }}
              className="flex-1 sm:flex-initial px-4 py-2.5 rounded-xl bg-slate-800/90 hover:bg-slate-800 border border-slate-700 text-slate-200 text-sm font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer"
            >
              <KeyRound className="w-4 h-4 text-emerald-400" />
              Código
            </button>

            <button
              onClick={() => {
                setCreateError(null);
                setShowCreateModal(true);
              }}
              className="flex-1 sm:flex-initial px-4 py-2.5 rounded-xl bg-gradient-to-r from-purple-600 to-indigo-600 hover:from-purple-500 hover:to-indigo-500 text-white text-sm font-semibold flex items-center justify-center gap-2 shadow-lg shadow-purple-600/25 transition-all cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Criar Campeonato
            </button>
          </div>
        </section>

        {/* Alerta de Solicitações Pendentes */}
        {pendingCount > 0 && (
          <div className="px-4 py-3 rounded-2xl bg-amber-500/10 border border-amber-500/30 flex items-center gap-3 text-amber-200 text-xs sm:text-sm">
            <Clock className="w-4 h-4 text-amber-400 shrink-0" />
            <span>
              Você possui <strong>{pendingCount}</strong>{' '}
              {pendingCount === 1
                ? 'solicitação de entrada aguardando'
                : 'solicitações de entrada aguardando'}{' '}
              aprovação do Líder.
            </span>
          </div>
        )}

        {/* Abas de Navegação */}
        <div className="flex items-center gap-2 border-b border-slate-800 pb-3">
          <button
            onClick={() => setActiveTab('mine')}
            className={`px-4 py-2 rounded-xl text-sm font-semibold flex items-center gap-2 transition-all cursor-pointer ${
              activeTab === 'mine'
                ? 'bg-purple-600 text-white shadow-md shadow-purple-600/20'
                : 'bg-slate-900 text-slate-400 hover:text-slate-200'
            }`}
          >
            <Trophy className="w-4 h-4" />
            Meus Campeonatos
            <span
              className={`px-1.5 py-0.5 text-xs rounded-md ${
                activeTab === 'mine'
                  ? 'bg-purple-800 text-purple-100'
                  : 'bg-slate-800 text-slate-400'
              }`}
            >
              {myChampionships.length}
            </span>
          </button>

          <button
            onClick={() => setActiveTab('explore')}
            className={`px-4 py-2 rounded-xl text-sm font-semibold flex items-center gap-2 transition-all cursor-pointer ${
              activeTab === 'explore'
                ? 'bg-emerald-600 text-white shadow-md shadow-emerald-600/20'
                : 'bg-slate-900 text-slate-400 hover:text-slate-200'
            }`}
          >
            <Compass className="w-4 h-4" />
            Explorar Públicos
          </button>
        </div>

        {/* Conteúdo das Abas */}
        {loading ? (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {[1, 2, 3, 4].map((n) => (
              <div
                key={n}
                className="h-44 rounded-3xl bg-slate-900/60 border border-slate-800/60 animate-pulse"
              />
            ))}
          </div>
        ) : activeTab === 'mine' ? (
          myChampionships.length === 0 ? (
            <div className="text-center py-14 px-4 rounded-3xl bg-slate-900/50 border border-dashed border-slate-800 space-y-4">
              <div className="h-14 w-14 rounded-2xl bg-purple-500/10 border border-purple-500/20 flex items-center justify-center mx-auto">
                <Flame className="w-7 h-7 text-purple-400" />
              </div>
              <div>
                <h2 className="text-lg font-bold text-white">
                  Você ainda não está em nenhum campeonato
                </h2>
                <p className="text-sm text-slate-400 max-w-md mx-auto mt-1">
                  Crie uma sala para seus amigos, insira um código de convite ou explore os campeonatos públicos abertos.
                </p>
              </div>
              <div className="flex flex-wrap justify-center gap-3 pt-2">
                <button
                  onClick={() => setShowCreateModal(true)}
                  className="px-4 py-2.5 rounded-xl bg-purple-600 hover:bg-purple-500 text-white text-sm font-semibold cursor-pointer"
                >
                  Criar Primeiro Campeonato
                </button>
                <button
                  onClick={() => setActiveTab('explore')}
                  className="px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-sm font-semibold cursor-pointer"
                >
                  Explorar Públicos
                </button>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {myChampionships.map((champ) => (
                <Link
                  key={champ.id}
                  href={`/championship/${champ.id}`}
                  className="group rounded-3xl bg-slate-900/90 hover:bg-slate-900 border border-slate-800 hover:border-purple-500/50 p-5 transition-all flex flex-col justify-between gap-4 shadow-lg"
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span
                          className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-medium ${
                            champ.visibility === 'private'
                              ? 'bg-slate-800 text-slate-300 border border-slate-700'
                              : 'bg-emerald-500/10 text-emerald-300 border border-emerald-500/30'
                          }`}
                        >
                          {champ.visibility === 'private' ? (
                            <>
                              <Lock className="w-3 h-3" /> Privado
                            </>
                          ) : (
                            <>
                              <Globe className="w-3 h-3" /> Público
                            </>
                          )}
                        </span>

                        {champ.my_role === 'leader' && (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-amber-500/15 text-amber-300 border border-amber-500/30">
                            <Crown className="w-3 h-3" /> Líder
                          </span>
                        )}
                      </div>

                      <span className="text-xs font-mono text-slate-500 bg-slate-950 px-2 py-1 rounded-lg border border-slate-800">
                        #{champ.invite_code}
                      </span>
                    </div>

                    <h3 className="text-lg font-bold text-white group-hover:text-purple-300 transition-colors mt-3">
                      {champ.title}
                    </h3>
                    {champ.description && (
                      <p className="text-xs text-slate-400 line-clamp-2 mt-1">
                        {champ.description}
                      </p>
                    )}
                  </div>

                  <div className="pt-3 border-t border-slate-800/80 flex items-center justify-between text-xs">
                    <div className="flex items-center gap-4">
                      <span className="flex items-center gap-1.5 text-slate-400">
                        <Users className="w-3.5 h-3.5 text-slate-500" />
                        {champ.member_count}{' '}
                        {champ.member_count === 1 ? 'jogador' : 'jogadores'}
                      </span>

                      <span className="font-semibold text-emerald-400">
                        {champ.my_points} pts
                      </span>

                      {champ.my_rank && (
                        <span className="font-semibold text-purple-300">
                          {champ.my_rank}º lugar
                        </span>
                      )}
                    </div>

                    <span className="inline-flex items-center gap-1 text-purple-400 font-semibold group-hover:translate-x-0.5 transition-transform">
                      Abrir <ArrowRight className="w-3.5 h-3.5" />
                    </span>
                  </div>
                </Link>
              ))}
            </div>
          )
        ) : publicChampionships.length === 0 ? (
          <div className="text-center py-14 px-4 rounded-3xl bg-slate-900/50 border border-dashed border-slate-800">
            <Compass className="w-10 h-10 text-slate-600 mx-auto mb-3" />
            <h2 className="text-base font-bold text-white">
              Nenhum campeonato público encontrado
            </h2>
            <p className="text-xs text-slate-400 mt-1">
              Seja o primeiro a criar um campeonato aberto para todos!
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {publicChampionships.map((champ) => {
              const isJoined = champ.my_status === 'approved';
              return (
                <div
                  key={champ.id}
                  className="rounded-3xl bg-slate-900/90 border border-slate-800 p-5 flex flex-col justify-between gap-4"
                >
                  <div>
                    <div className="flex items-center justify-between">
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-medium bg-emerald-500/10 text-emerald-300 border border-emerald-500/30">
                        <Globe className="w-3 h-3" /> Aberto
                      </span>
                      <span className="text-xs text-slate-400 flex items-center gap-1">
                        <Users className="w-3.5 h-3.5" /> {champ.member_count}
                      </span>
                    </div>

                    <h3 className="text-lg font-bold text-white mt-3">
                      {champ.title}
                    </h3>
                    <p className="text-xs text-slate-400 line-clamp-2 mt-1">
                      {champ.description || 'Campeonato aberto da comunidade.'}
                    </p>
                  </div>

                  <div className="pt-3 border-t border-slate-800/80 flex items-center justify-end">
                    {isJoined ? (
                      <Link
                        href={`/championship/${champ.id}`}
                        className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-emerald-300 text-xs font-semibold flex items-center gap-1.5"
                      >
                        <CheckCircle2 className="w-4 h-4" />
                        Já participa • Abrir
                      </Link>
                    ) : (
                      <button
                        onClick={() => handleJoinPublic(champ.id)}
                        disabled={joiningId === champ.id}
                        className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
                      >
                        {joiningId === champ.id ? 'Entrando...' : 'Entrar Agora'}
                        <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </main>

      {/* Navegação Inferior Mobile */}
      <nav className="md:hidden fixed bottom-0 inset-x-0 z-30 bg-slate-950/95 backdrop-blur-xl border-t border-slate-800 px-6 py-2.5 flex items-center justify-around">
        <button
          onClick={() => setActiveTab('mine')}
          className={`flex flex-col items-center gap-1 text-xs font-medium ${
            activeTab === 'mine' ? 'text-purple-400' : 'text-slate-500'
          }`}
        >
          <Trophy className="w-5 h-5" />
          Início
        </button>

        <button
          onClick={() => setActiveTab('explore')}
          className={`flex flex-col items-center gap-1 text-xs font-medium ${
            activeTab === 'explore' ? 'text-emerald-400' : 'text-slate-500'
          }`}
        >
          <Compass className="w-5 h-5" />
          Explorar
        </button>

        <button
          onClick={() => setShowCreateModal(true)}
          className="flex flex-col items-center gap-1 text-xs font-medium text-purple-300"
        >
          <div className="h-8 w-8 rounded-full bg-purple-600 flex items-center justify-center -mt-3 shadow-lg shadow-purple-600/40 text-white">
            <Plus className="w-5 h-5" />
          </div>
          Criar
        </button>

        <Link
          href="/profile"
          className="flex flex-col items-center gap-1 text-xs font-medium text-slate-500 hover:text-slate-300"
        >
          <User className="w-5 h-5" />
          Perfil
        </Link>
      </nav>

      {/* MODAL 1: ENTRAR COM CÓDIGO */}
      {showCodeModal && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-800 rounded-3xl max-w-md w-full p-6 space-y-5 shadow-2xl">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="h-10 w-10 rounded-xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center">
                  <KeyRound className="w-5 h-5 text-emerald-400" />
                </div>
                <div>
                  <h3 className="text-lg font-bold text-white">Entrar com Código</h3>
                  <p className="text-xs text-slate-400">
                    Digite o código de 6 dígitos enviado pelo Líder
                  </p>
                </div>
              </div>
              <button
                onClick={() => setShowCodeModal(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {codeFeedback && (
              <div
                className={`p-3 rounded-xl text-xs font-medium border ${
                  codeFeedback.type === 'success'
                    ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                    : 'bg-rose-500/10 border-rose-500/30 text-rose-300'
                }`}
              >
                {codeFeedback.text}
              </div>
            )}

            <form onSubmit={handleJoinByCode} className="space-y-4">
              <input
                type="text"
                maxLength={10}
                required
                value={inviteCode}
                onChange={(e) => setInviteCode(e.target.value.toUpperCase())}
                placeholder="EX: A1B2C3"
                className="w-full px-4 py-3 rounded-xl bg-slate-950 border border-slate-800 text-center font-mono text-lg tracking-widest uppercase text-white placeholder-slate-600 focus:outline-none focus:border-emerald-500"
              />

              <button
                type="submit"
                disabled={codeLoading}
                className="w-full py-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-semibold text-sm transition-colors cursor-pointer"
              >
                {codeLoading ? 'Verificando...' : 'Solicitar Entrada'}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 2: CRIAR CAMPEONATO */}
      {showCreateModal && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-slate-900 border border-slate-800 rounded-3xl max-w-xl w-full p-6 my-8 space-y-5 shadow-2xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-xl font-bold text-white">Novo Campeonato</h3>
                <p className="text-xs text-slate-400">
                  Você será o Líder e poderá editar regras ou criar bônus depois
                </p>
              </div>
              <button
                onClick={() => setShowCreateModal(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {createError && (
              <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs">
                {createError}
              </div>
            )}

            <form onSubmit={handleCreateChampionship} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                  Nome do Campeonato *
                </label>
                <input
                  type="text"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Ex: Copa dos Rolês 2026"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-purple-500"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                  Descrição / Regras Gerais
                </label>
                <textarea
                  rows={2}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Explique como funciona a disputa entre a galera..."
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-purple-500"
                />
              </div>

              {/* Visibilidade */}
              <div className="grid grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => setVisibility('private')}
                  className={`p-3 rounded-2xl border text-left transition-all cursor-pointer ${
                    visibility === 'private'
                      ? 'bg-purple-600/15 border-purple-500 text-white'
                      : 'bg-slate-950 border-slate-800 text-slate-400'
                  }`}
                >
                  <div className="flex items-center gap-2 font-semibold text-sm">
                    <Lock className="w-4 h-4 text-purple-400" /> Privado
                  </div>
                  <p className="text-[11px] text-slate-400 mt-1">
                    Acesso apenas por código e aprovação do Líder.
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => setVisibility('public')}
                  className={`p-3 rounded-2xl border text-left transition-all cursor-pointer ${
                    visibility === 'public'
                      ? 'bg-emerald-600/15 border-emerald-500 text-white'
                      : 'bg-slate-950 border-slate-800 text-slate-400'
                  }`}
                >
                  <div className="flex items-center gap-2 font-semibold text-sm">
                    <Globe className="w-4 h-4 text-emerald-400" /> Público
                  </div>
                  <p className="text-[11px] text-slate-400 mt-1">
                    Visível na aba Explorar para qualquer usuário entrar.
                  </p>
                </button>
              </div>

              {/* Toggle Feed */}
              <label className="flex items-center justify-between p-3 rounded-xl bg-slate-950 border border-slate-800 cursor-pointer">
                <div>
                  <span className="text-xs font-semibold text-slate-200 block">
                    Ativar Feed de Atividades
                  </span>
                  <span className="text-[11px] text-slate-500">
                    Mostra os check-ins recentes para todos os participantes
                  </span>
                </div>
                <input
                  type="checkbox"
                  checked={feedEnabled}
                  onChange={(e) => setFeedEnabled(e.target.checked)}
                  className="h-4 w-4 accent-purple-600"
                />
              </label>

              {/* Categorias / Características */}
              <div className="space-y-2.5 pt-1">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-semibold text-slate-300">
                    Características e Pontos *
                  </label>
                  <button
                    type="button"
                    onClick={addDraftCategory}
                    className="text-xs font-semibold text-purple-400 hover:text-purple-300 flex items-center gap-1 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" /> Adicionar item
                  </button>
                </div>

                <div className="space-y-2">
                  {draftCategories.map((cat, idx) => (
                    <div key={idx} className="flex items-center gap-2">
                      <input
                        type="text"
                        maxLength={4}
                        value={cat.icon}
                        onChange={(e) =>
                          updateDraftCategory(idx, 'icon', e.target.value)
                        }
                        className="w-12 px-2 py-2 rounded-xl bg-slate-950 border border-slate-800 text-center text-sm"
                        title="Emoji"
                      />
                      <input
                        type="text"
                        required
                        value={cat.name}
                        onChange={(e) =>
                          updateDraftCategory(idx, 'name', e.target.value)
                        }
                        placeholder="Ex: Cabelo loiro, Tatuagem..."
                        className="flex-1 px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-purple-500"
                      />
                      <div className="flex items-center bg-slate-950 border border-slate-800 rounded-xl px-2.5 py-2 w-24">
                        <input
                          type="number"
                          required
                          value={cat.points}
                          onChange={(e) =>
                            updateDraftCategory(
                              idx,
                              'points',
                              parseInt(e.target.value || '0', 10)
                            )
                          }
                          className="w-full bg-transparent text-sm text-right font-bold text-emerald-400 focus:outline-none"
                        />
                        <span className="text-xs text-slate-500 ml-1">pts</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => removeDraftCategory(idx)}
                        disabled={draftCategories.length <= 1}
                        className="p-2 text-slate-500 hover:text-rose-400 disabled:opacity-30 cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              <div className="pt-2 flex items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  className="px-4 py-2.5 rounded-xl bg-slate-800 text-slate-300 text-sm font-semibold cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={creating}
                  className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-purple-600 to-indigo-600 hover:from-purple-500 hover:to-indigo-500 disabled:opacity-50 text-white text-sm font-semibold shadow-lg shadow-purple-600/25 cursor-pointer"
                >
                  {creating ? 'Criando...' : 'Criar Campeonato'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}