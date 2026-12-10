'use client';

import { useEffect, useState, useCallback, useMemo } from 'react';
import { useParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import { createClient } from '@/lib/supabase/client';
import {
  BonusType,
  Category,
  Championship,
  ChampionshipMember,
  MemberWithProfile,
  Profile,
  Promotion,
  ScoreLog,
  ScoreLogItem,
  ScoreLogWithDetails,
  Visibility,
} from '@/types/database';
import {
  buildChampionshipRanking,
  calculateCheckinScore,
  computeChampionshipStats,
  formatCountdown,
  getActivePromotions,
} from '@/lib/scoring';
import {
  ArrowLeft,
  Trophy,
  Plus,
  Flame,
  Zap,
  Clock,
  Activity,
  BarChart3,
  Shield,
  Crown,
  Copy,
  Check,
  Users,
  CheckCircle2,
  XCircle,
  Trash2,
  Sparkles,
  Calendar,
  Award,
  TrendingUp,
  Layers,
  Star,
  Lock,
  Globe,
  X,
  UserMinus,
  Settings,
} from 'lucide-react';

type TabKey = 'ranking' | 'feed' | 'stats' | 'admin';

function toLocalDateTimeInput(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(
    date.getDate()
  )}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export default function ChampionshipDetailPage() {
  const params = useParams<{ id: string }>();
  const championshipId = params.id;
  const router = useRouter();
  const supabase = createClient();

  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  const [championship, setChampionship] = useState<Championship | null>(null);
  const [members, setMembers] = useState<MemberWithProfile[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [promotions, setPromotions] = useState<Promotion[]>([]);
  const [logs, setLogs] = useState<ScoreLogWithDetails[]>([]);

  const [loading, setLoading] = useState(true);
  const [accessDenied, setAccessDenied] = useState(false);
  const [activeTab, setActiveTab] = useState<TabKey>('ranking');
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [copiedCode, setCopiedCode] = useState(false);

  // Modal: Check-in de Pontos
  const [showCheckinModal, setShowCheckinModal] = useState(false);
  const [selectedCategoryIds, setSelectedCategoryIds] = useState<string[]>([]);
  const [checkinDate, setCheckinDate] = useState<string>(() =>
    toLocalDateTimeInput(new Date())
  );
  const [checkinNote, setCheckinNote] = useState('');
  const [submittingCheckin, setSubmittingCheckin] = useState(false);

  // Admin: Nova Categoria
  const [newCatIcon, setNewCatIcon] = useState('🔥');
  const [newCatName, setNewCatName] = useState('');
  const [newCatPoints, setNewCatPoints] = useState<number>(3);

  // Admin: Nova Promoção
  const [promoTitle, setPromoTitle] = useState('');
  const [promoCategoryId, setPromoCategoryId] = useState<string>('all');
  const [promoBonusType, setPromoBonusType] = useState<BonusType>('multiplier');
  const [promoBonusValue, setPromoBonusValue] = useState<number>(2);
  const [promoStartsAt, setPromoStartsAt] = useState<string>(() =>
    toLocalDateTimeInput(new Date())
  );
  const [promoEndsAt, setPromoEndsAt] = useState<string>(() =>
    toLocalDateTimeInput(new Date(Date.now() + 24 * 60 * 60 * 1000))
  );

  // Admin: Configurações Gerais
  const [editTitle, setEditTitle] = useState('');
  const [editDescription, setEditDescription] = useState('');
  const [editVisibility, setEditVisibility] = useState<Visibility>('private');
  const [editFeedEnabled, setEditFeedEnabled] = useState(true);
  const [savingSettings, setSavingSettings] = useState(false);
  const [adminToast, setAdminToast] = useState<string | null>(null);

  // Relógio em tempo real para o contador regressivo das promoções
  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  const loadChampionshipData = useCallback(async () => {
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      router.push('/login');
      return;
    }
    setCurrentUserId(user.id);

    const [champRes, membersRes, catsRes, promosRes, logsRes] = await Promise.all([
      supabase
        .from('championships')
        .select('*')
        .eq('id', championshipId)
        .single(),
      supabase
        .from('championship_members')
        .select('*')
        .eq('championship_id', championshipId),
      supabase
        .from('categories')
        .select('*')
        .eq('championship_id', championshipId)
        .order('points', { ascending: false }),
      supabase
        .from('promotions')
        .select('*')
        .eq('championship_id', championshipId)
        .order('ends_at', { ascending: true }),
      supabase
        .from('score_logs')
        .select('*')
        .eq('championship_id', championshipId)
        .order('occurred_at', { ascending: false }),
    ]);

    if (champRes.error || !champRes.data) {
      setAccessDenied(true);
      setLoading(false);
      return;
    }

    const champData = champRes.data as Championship;
    const rawMembers = (membersRes.data ?? []) as ChampionshipMember[];
    const rawLogs = (logsRes.data ?? []) as ScoreLog[];

    // Coleta todos os IDs de usuários envolvidos para buscar os perfis de uma vez
    const userIds = Array.from(
      new Set([
        champData.leader_id,
        ...rawMembers.map((m) => m.user_id),
        ...rawLogs.map((l) => l.user_id),
      ])
    );

    const logIds = rawLogs.map((l) => l.id);

    const [profilesRes, itemsRes] = await Promise.all([
      userIds.length > 0
        ? supabase.from('profiles').select('*').in('id', userIds)
        : Promise.resolve({ data: [] }),
      logIds.length > 0
        ? supabase.from('score_log_items').select('*').in('score_log_id', logIds)
        : Promise.resolve({ data: [] }),
    ]);

    const profilesMap = new Map<string, Profile>();
    for (const p of (profilesRes.data ?? []) as Profile[]) {
      profilesMap.set(p.id, p);
    }

    const fallbackProfile = (uid: string): Profile => ({
      id: uid,
      username: 'jogador',
      full_name: 'Participante',
      avatar_url: null,
      bio: '',
      created_at: new Date().toISOString(),
    });

    const hydratedMembers: MemberWithProfile[] = rawMembers.map((m) => ({
      ...m,
      profile: profilesMap.get(m.user_id) ?? fallbackProfile(m.user_id),
    }));

    const itemsByLogId = new Map<string, ScoreLogItem[]>();
    for (const item of (itemsRes.data ?? []) as ScoreLogItem[]) {
      const list = itemsByLogId.get(item.score_log_id) ?? [];
      list.push(item);
      itemsByLogId.set(item.score_log_id, list);
    }

    const hydratedLogs: ScoreLogWithDetails[] = rawLogs.map((l) => ({
      ...l,
      profile: profilesMap.get(l.user_id) ?? fallbackProfile(l.user_id),
      items: itemsByLogId.get(l.id) ?? [],
    }));

    setChampionship(champData);
    setEditTitle(champData.title);
    setEditDescription(champData.description);
    setEditVisibility(champData.visibility);
    setEditFeedEnabled(champData.feed_enabled);

    setMembers(hydratedMembers);
    setCategories((catsRes.data ?? []) as Category[]);
    setPromotions((promosRes.data ?? []) as Promotion[]);
    setLogs(hydratedLogs);
    setLoading(false);
  }, [championshipId, router, supabase]);

  useEffect(() => {
    loadChampionshipData();
  }, [loadChampionshipData]);

  // Atualização em tempo real quando houver novos pontos, membros ou promoções
  useEffect(() => {
    const channel = supabase
      .channel(`champ-live-${championshipId}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'score_logs',
          filter: `championship_id=eq.${championshipId}`,
        },
        () => loadChampionshipData()
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'championship_members',
          filter: `championship_id=eq.${championshipId}`,
        },
        () => loadChampionshipData()
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'promotions',
          filter: `championship_id=eq.${championshipId}`,
        },
        () => loadChampionshipData()
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [championshipId, loadChampionshipData, supabase]);

  const myMembership = useMemo(
    () => members.find((m) => m.user_id === currentUserId) ?? null,
    [members, currentUserId]
  );

  const isLeader =
    championship?.leader_id === currentUserId || myMembership?.role === 'leader';
  const isApprovedMember = isLeader || myMembership?.status === 'approved';

  const activePromotions = useMemo(
    () => getActivePromotions(promotions, new Date(nowMs)),
    [promotions, nowMs]
  );

  const ranking = useMemo(
    () => buildChampionshipRanking(members, logs),
    [members, logs]
  );

  const stats = useMemo(
    () => computeChampionshipStats(logs, ranking),
    [logs, ranking]
  );

  const pendingMembers = useMemo(
    () => members.filter((m) => m.status === 'pending'),
    [members]
  );

  const approvedMembers = useMemo(
    () => members.filter((m) => m.status === 'approved'),
    [members]
  );

  // Prévia em tempo real do check-in selecionado
  const checkinPreview = useMemo(() => {
    const selected = categories.filter((c) => selectedCategoryIds.includes(c.id));
    const refDate = checkinDate ? new Date(checkinDate) : new Date();
    return calculateCheckinScore(selected, promotions, refDate);
  }, [categories, selectedCategoryIds, promotions, checkinDate]);

  function showToast(message: string) {
    setAdminToast(message);
    setTimeout(() => setAdminToast(null), 3500);
  }

  function handleCopyInviteCode() {
    if (!championship) return;
    navigator.clipboard.writeText(championship.invite_code);
    setCopiedCode(true);
    setTimeout(() => setCopiedCode(false), 2000);
  }

  function toggleCategorySelection(categoryId: string) {
    setSelectedCategoryIds((prev) =>
      prev.includes(categoryId)
        ? prev.filter((id) => id !== categoryId)
        : [...prev, categoryId]
    );
  }

  async function handleSubmitCheckin(e: React.FormEvent) {
    e.preventDefault();
    if (!currentUserId || selectedCategoryIds.length === 0) return;

    setSubmittingCheckin(true);
    const occurredIso = checkinDate
      ? new Date(checkinDate).toISOString()
      : new Date().toISOString();

    const { data: insertedLog, error: logError } = await supabase
      .from('score_logs')
      .insert({
        championship_id: championshipId,
        user_id: currentUserId,
        total_points: checkinPreview.total_points,
        note: checkinNote.trim(),
        occurred_at: occurredIso,
      })
      .select()
      .single();

    if (logError || !insertedLog) {
      setSubmittingCheckin(false);
      return;
    }

    const itemsPayload = checkinPreview.items.map((item) => ({
      score_log_id: insertedLog.id,
      category_id: item.category_id,
      category_name: `${item.icon} ${item.category_name}`,
      base_points: item.base_points,
      bonus_points: item.bonus_points,
    }));

    await supabase.from('score_log_items').insert(itemsPayload);

    setSubmittingCheckin(false);
    setShowCheckinModal(false);
    setSelectedCategoryIds([]);
    setCheckinNote('');
    setCheckinDate(toLocalDateTimeInput(new Date()));
    loadChampionshipData();
  }

  async function handleDeleteLog(logId: string) {
    await supabase.from('score_logs').delete().eq('id', logId);
    loadChampionshipData();
  }

  // ==========================================================================
  // AÇÕES DO PAINEL DO LÍDER
  // ==========================================================================

  async function handleMemberDecision(
    memberId: string,
    status: 'approved' | 'rejected'
  ) {
    await supabase
      .from('championship_members')
      .update({ status })
      .eq('id', memberId);
    showToast(
      status === 'approved' ? 'Participante aprovado!' : 'Solicitação recusada.'
    );
    loadChampionshipData();
  }

  async function handleRemoveMember(memberId: string) {
    await supabase.from('championship_members').delete().eq('id', memberId);
    showToast('Participante removido do campeonato.');
    loadChampionshipData();
  }

  async function handleAddCategory(e: React.FormEvent) {
    e.preventDefault();
    if (!newCatName.trim() || Number(newCatPoints) === 0) return;

    await supabase.from('categories').insert({
      championship_id: championshipId,
      icon: newCatIcon.trim() || '⭐',
      name: newCatName.trim(),
      points: Number(newCatPoints),
    });

    setNewCatName('');
    setNewCatPoints(3);
    showToast('Nova categoria adicionada!');
    loadChampionshipData();
  }

  async function handleDeleteCategory(categoryId: string) {
    await supabase.from('categories').delete().eq('id', categoryId);
    showToast('Categoria removida.');
    loadChampionshipData();
  }

  async function handleCreatePromotion(e: React.FormEvent) {
    e.preventDefault();
    if (!promoTitle.trim() || Number(promoBonusValue) <= 0) return;

    const startIso = new Date(promoStartsAt).toISOString();
    const endIso = new Date(promoEndsAt).toISOString();

    if (new Date(endIso) <= new Date(startIso)) {
      showToast('A data de término precisa ser depois do início.');
      return;
    }

    await supabase.from('promotions').insert({
      championship_id: championshipId,
      title: promoTitle.trim(),
      category_id: promoCategoryId === 'all' ? null : promoCategoryId,
      bonus_type: promoBonusType,
      bonus_value: Number(promoBonusValue),
      starts_at: startIso,
      ends_at: endIso,
    });

    setPromoTitle('');
    showToast('Promoção ativada com sucesso!');
    loadChampionshipData();
  }

  async function handleDeletePromotion(promoId: string) {
    await supabase.from('promotions').delete().eq('id', promoId);
    showToast('Promoção encerrada.');
    loadChampionshipData();
  }

  async function handleSaveSettings(e: React.FormEvent) {
    e.preventDefault();
    if (!editTitle.trim()) return;
    setSavingSettings(true);

    await supabase
      .from('championships')
      .update({
        title: editTitle.trim(),
        description: editDescription.trim(),
        visibility: editVisibility,
        feed_enabled: editFeedEnabled,
      })
      .eq('id', championshipId);

    setSavingSettings(false);
    showToast('Configurações atualizadas!');
    loadChampionshipData();
  }

  async function handleDeleteChampionship() {
    const confirmed = window.confirm(
      'Tem certeza que deseja excluir este campeonato permanentemente? Todos os pontos e rankings serão apagados.'
    );
    if (!confirmed) return;

    await supabase.from('championships').delete().eq('id', championshipId);
    router.push('/');
  }

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-950 text-slate-100 p-4 max-w-5xl mx-auto space-y-4">
        <div className="h-14 rounded-2xl bg-slate-900 animate-pulse" />
        <div className="h-40 rounded-3xl bg-slate-900 animate-pulse" />
        <div className="h-64 rounded-3xl bg-slate-900 animate-pulse" />
      </div>
    );
  }

  if (accessDenied || !championship || !isApprovedMember) {
    return (
      <div className="min-h-screen bg-slate-950 text-slate-100 flex items-center justify-center p-4">
        <div className="max-w-md w-full rounded-3xl bg-slate-900 border border-slate-800 p-6 text-center space-y-4">
          <div className="h-12 w-12 rounded-2xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center mx-auto">
            <Lock className="w-6 h-6 text-amber-400" />
          </div>
          <h1 className="text-xl font-bold text-white">
            {myMembership?.status === 'pending'
              ? 'Aguardando Aprovação'
              : 'Acesso Restrito'}
          </h1>
          <p className="text-sm text-slate-400">
            {myMembership?.status === 'pending'
              ? 'Sua solicitação foi enviada ao Líder deste campeonato. Assim que ele aprovar, você poderá entrar!'
              : 'Você não participa deste campeonato ou ele é privado.'}
          </p>
          <Link
            href="/"
            className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-purple-600 hover:bg-purple-500 text-white text-sm font-semibold"
          >
            <ArrowLeft className="w-4 h-4" /> Voltar ao Dashboard
          </Link>
        </div>
      </div>
    );
  }

  const podiumTop3 = ranking.slice(0, 3);

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 pb-24">
      {/* Toast de feedback do Admin */}
      {adminToast && (
        <div className="fixed top-20 right-4 z-50 px-4 py-3 rounded-2xl bg-emerald-600 text-white text-xs sm:text-sm font-semibold shadow-xl flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4" />
          {adminToast}
        </div>
      )}

      {/* Header Superior */}
      <header className="sticky top-0 z-30 bg-slate-950/90 backdrop-blur-xl border-b border-slate-800/80">
        <div className="max-w-5xl mx-auto px-4 h-16 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <Link
              href="/"
              className="p-2 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-800 text-slate-300 shrink-0"
            >
              <ArrowLeft className="w-4 h-4" />
            </Link>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h1 className="text-base sm:text-lg font-extrabold text-white truncate">
                  {championship.title}
                </h1>
                {isLeader && (
                  <span className="shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-500/15 text-amber-300 border border-amber-500/30">
                    <Crown className="w-3 h-3" /> Líder
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2 text-xs text-slate-400">
                <span>
                  {championship.visibility === 'private' ? 'Privado' : 'Público'}
                </span>
                <span>•</span>
                <button
                  onClick={handleCopyInviteCode}
                  className="inline-flex items-center gap-1 font-mono text-purple-300 hover:text-purple-200 cursor-pointer"
                  title="Copiar código de convite"
                >
                  #{championship.invite_code}
                  {copiedCode ? (
                    <Check className="w-3 h-3 text-emerald-400" />
                  ) : (
                    <Copy className="w-3 h-3" />
                  )}
                </button>
              </div>
            </div>
          </div>

          <button
            onClick={() => {
              setSelectedCategoryIds([]);
              setCheckinDate(toLocalDateTimeInput(new Date()));
              setCheckinNote('');
              setShowCheckinModal(true);
            }}
            className="shrink-0 px-3.5 sm:px-4 py-2.5 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-600 hover:from-emerald-400 hover:to-teal-500 text-slate-950 font-extrabold text-xs sm:text-sm flex items-center gap-1.5 shadow-lg shadow-emerald-500/20 transition-all cursor-pointer"
          >
            <Plus className="w-4 h-4 stroke-[2.5]" />
            <span>Registrar Pontos</span>
          </button>
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-4 pt-5 space-y-6">
        {/* Banner de Promoções Ativas com Countdown */}
        {activePromotions.length > 0 && (
          <section className="space-y-2.5">
            {activePromotions.map((promo) => {
              const targetCategory = categories.find(
                (c) => c.id === promo.category_id
              );
              return (
                <div
                  key={promo.id}
                  className="rounded-2xl bg-gradient-to-r from-orange-600/20 via-purple-600/20 to-pink-600/20 border border-orange-500/40 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="flex items-start sm:items-center gap-3">
                    <div className="h-10 w-10 rounded-xl bg-orange-500/20 border border-orange-500/40 flex items-center justify-center shrink-0">
                      <Zap className="w-5 h-5 text-orange-400 animate-pulse" />
                    </div>
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="px-2 py-0.5 rounded-md bg-orange-500 text-slate-950 text-[11px] font-extrabold uppercase">
                          {promo.bonus_type === 'multiplier'
                            ? `${promo.bonus_value}x Pontos`
                            : `+${promo.bonus_value} Pts`}
                        </span>
                        <h2 className="text-sm font-bold text-white">
                          {promo.title}
                        </h2>
                      </div>
                      <p className="text-xs text-slate-300 mt-0.5">
                        Válido para:{' '}
                        <strong className="text-orange-300">
                          {targetCategory
                            ? `${targetCategory.icon} ${targetCategory.name}`
                            : 'Todas as características'}
                        </strong>
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-slate-950/80 border border-orange-500/30 self-start sm:self-center">
                    <Clock className="w-3.5 h-3.5 text-orange-400" />
                    <span className="font-mono text-xs font-bold text-orange-300">
                      {formatCountdown(promo.ends_at, nowMs)}
                    </span>
                  </div>
                </div>
              );
            })}
          </section>
        )}

        {/* Abas Internas do Campeonato */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 border-b border-slate-800">
          <button
            onClick={() => setActiveTab('ranking')}
            className={`px-3.5 py-2 rounded-xl text-xs sm:text-sm font-semibold flex items-center gap-1.5 whitespace-nowrap transition-all cursor-pointer ${
              activeTab === 'ranking'
                ? 'bg-purple-600 text-white shadow-md shadow-purple-600/20'
                : 'text-slate-400 hover:text-white hover:bg-slate-900'
            }`}
          >
            <Trophy className="w-4 h-4" />
            Ranking
          </button>

          {championship.feed_enabled && (
            <button
              onClick={() => setActiveTab('feed')}
              className={`px-3.5 py-2 rounded-xl text-xs sm:text-sm font-semibold flex items-center gap-1.5 whitespace-nowrap transition-all cursor-pointer ${
                activeTab === 'feed'
                  ? 'bg-purple-600 text-white shadow-md shadow-purple-600/20'
                  : 'text-slate-400 hover:text-white hover:bg-slate-900'
              }`}
            >
              <Activity className="w-4 h-4" />
              Feed
              <span className="px-1.5 py-0.2 rounded bg-slate-800 text-[11px] text-slate-300">
                {logs.length}
              </span>
            </button>
          )}

          <button
            onClick={() => setActiveTab('stats')}
            className={`px-3.5 py-2 rounded-xl text-xs sm:text-sm font-semibold flex items-center gap-1.5 whitespace-nowrap transition-all cursor-pointer ${
              activeTab === 'stats'
                ? 'bg-purple-600 text-white shadow-md shadow-purple-600/20'
                : 'text-slate-400 hover:text-white hover:bg-slate-900'
            }`}
          >
            <BarChart3 className="w-4 h-4" />
            Estatísticas
          </button>

          {isLeader && (
            <button
              onClick={() => setActiveTab('admin')}
              className={`px-3.5 py-2 rounded-xl text-xs sm:text-sm font-semibold flex items-center gap-1.5 whitespace-nowrap transition-all cursor-pointer ${
                activeTab === 'admin'
                  ? 'bg-amber-500 text-slate-950 font-bold shadow-md shadow-amber-500/20'
                  : 'text-slate-400 hover:text-white hover:bg-slate-900'
              }`}
            >
              <Shield className="w-4 h-4" />
              Admin
              {pendingMembers.length > 0 && (
                <span className="px-1.5 py-0.2 rounded-full bg-rose-500 text-white text-[11px] font-bold">
                  {pendingMembers.length}
                </span>
              )}
            </button>
          )}
        </div>

        {/* =================================================================== */}
        {/* ABA 1: RANKING (PÓDIO + TABELA + REGRAS)                            */}
        {/* =================================================================== */}
        {activeTab === 'ranking' && (
          <div className="space-y-6">
            {/* Pódio Visual Top 3 */}
            {podiumTop3.length > 0 && (
              <section className="rounded-3xl bg-gradient-to-b from-slate-900 to-slate-950 border border-slate-800 p-5 sm:p-6">
                <h2 className="text-xs font-bold uppercase tracking-wider text-slate-400 mb-5 flex items-center gap-1.5">
                  <Crown className="w-4 h-4 text-amber-400" /> Pódio Atual
                </h2>

                <div className="grid grid-cols-3 gap-2 sm:gap-4 items-end max-w-2xl mx-auto pt-2">
                  {/* 2º Lugar */}
                  <div className="flex flex-col items-center">
                    {podiumTop3[1] ? (
                      <>
                        <div className="h-12 w-12 sm:h-14 sm:w-14 rounded-full bg-slate-800 border-2 border-slate-400 flex items-center justify-center font-bold text-base sm:text-lg text-slate-200 mb-2">
                          {podiumTop3[1].profile.full_name[0]?.toUpperCase()}
                        </div>
                        <p className="text-xs sm:text-sm font-bold text-white truncate max-w-full">
                          {podiumTop3[1].profile.full_name.split(' ')[0]}
                        </p>
                        <p className="text-xs font-semibold text-slate-400 mb-2">
                          {podiumTop3[1].total_points} pts
                        </p>
                        <div className="w-full h-20 rounded-t-2xl bg-gradient-to-t from-slate-800/80 to-slate-700/40 border-t-2 border-slate-400 flex items-center justify-center font-extrabold text-xl text-slate-300">
                          2º
                        </div>
                      </>
                    ) : (
                      <div className="w-full h-20 rounded-t-2xl bg-slate-900/40 border border-dashed border-slate-800 flex items-center justify-center text-xs text-slate-600">
                        2º
                      </div>
                    )}
                  </div>

                  {/* 1º Lugar */}
                  <div className="flex flex-col items-center">
                    <Crown className="w-6 h-6 text-amber-400 mb-1 animate-bounce" />
                    <div className="h-14 w-14 sm:h-16 sm:w-16 rounded-full bg-amber-500/20 border-2 border-amber-400 flex items-center justify-center font-extrabold text-lg sm:text-xl text-amber-300 mb-2 shadow-lg shadow-amber-500/20">
                      {podiumTop3[0].profile.full_name[0]?.toUpperCase()}
                    </div>
                    <p className="text-xs sm:text-sm font-extrabold text-white truncate max-w-full">
                      {podiumTop3[0].profile.full_name.split(' ')[0]}
                    </p>
                    <p className="text-xs sm:text-sm font-extrabold text-amber-400 mb-2">
                      {podiumTop3[0].total_points} pts
                    </p>
                    <div className="w-full h-28 rounded-t-2xl bg-gradient-to-t from-amber-500/25 to-amber-400/10 border-t-2 border-amber-400 flex items-center justify-center font-extrabold text-2xl text-amber-300">
                      1º
                    </div>
                  </div>

                  {/* 3º Lugar */}
                  <div className="flex flex-col items-center">
                    {podiumTop3[2] ? (
                      <>
                        <div className="h-12 w-12 sm:h-14 sm:w-14 rounded-full bg-orange-950/60 border-2 border-orange-500/70 flex items-center justify-center font-bold text-base sm:text-lg text-orange-200 mb-2">
                          {podiumTop3[2].profile.full_name[0]?.toUpperCase()}
                        </div>
                        <p className="text-xs sm:text-sm font-bold text-white truncate max-w-full">
                          {podiumTop3[2].profile.full_name.split(' ')[0]}
                        </p>
                        <p className="text-xs font-semibold text-orange-300/80 mb-2">
                          {podiumTop3[2].total_points} pts
                        </p>
                        <div className="w-full h-16 rounded-t-2xl bg-gradient-to-t from-orange-900/40 to-orange-700/20 border-t-2 border-orange-500/70 flex items-center justify-center font-extrabold text-xl text-orange-300">
                          3º
                        </div>
                      </>
                    ) : (
                      <div className="w-full h-16 rounded-t-2xl bg-slate-900/40 border border-dashed border-slate-800 flex items-center justify-center text-xs text-slate-600">
                        3º
                      </div>
                    )}
                  </div>
                </div>
              </section>
            )}

            {/* Classificação Geral */}
            <section className="rounded-3xl bg-slate-900/80 border border-slate-800 overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between">
                <h3 className="text-sm font-bold text-white flex items-center gap-2">
                  <Users className="w-4 h-4 text-purple-400" />
                  Classificação Geral ({ranking.length})
                </h3>
                <span className="text-xs text-slate-400">Pontuação Total</span>
              </div>

              <div className="divide-y divide-slate-800/70">
                {ranking.map((entry) => {
                  const isMe = entry.user_id === currentUserId;
                  return (
                    <div
                      key={entry.user_id}
                      className={`px-5 py-3.5 flex items-center justify-between gap-3 ${
                        isMe ? 'bg-purple-600/10' : ''
                      }`}
                    >
                      <div className="flex items-center gap-3.5 min-w-0">
                        <span
                          className={`w-7 text-center font-extrabold text-sm ${
                            entry.rank === 1
                              ? 'text-amber-400'
                              : entry.rank === 2
                              ? 'text-slate-300'
                              : entry.rank === 3
                              ? 'text-orange-400'
                              : 'text-slate-500'
                          }`}
                        >
                          #{entry.rank}
                        </span>

                        <div className="h-10 w-10 rounded-full bg-slate-800 border border-slate-700 flex items-center justify-center font-bold text-sm text-purple-300 shrink-0">
                          {entry.profile.full_name[0]?.toUpperCase()}
                        </div>

                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <p className="text-sm font-bold text-white truncate">
                              {entry.profile.full_name}
                            </p>
                            {isMe && (
                              <span className="px-1.5 py-0.5 rounded bg-purple-500/20 text-purple-300 text-[10px] font-semibold">
                                Você
                              </span>
                            )}
                            {entry.role === 'leader' && (
                              <Crown className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                            )}
                          </div>
                          <p className="text-xs text-slate-400">
                            @{entry.profile.username} • {entry.checkins_count}{' '}
                            {entry.checkins_count === 1 ? 'registro' : 'registros'}
                          </p>
                        </div>
                      </div>

                      <div className="text-right shrink-0">
                        <span className="text-base sm:text-lg font-extrabold text-emerald-400">
                          {entry.total_points}
                        </span>
                        <span className="text-xs text-slate-500 ml-1">pts</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>

            {/* Tabela de Regras / Categorias */}
            <section className="rounded-3xl bg-slate-900/60 border border-slate-800 p-5 space-y-3">
              <h3 className="text-sm font-bold text-white flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-emerald-400" />
                Tabela de Pontuação do Campeonato
              </h3>
              <div className="flex flex-wrap gap-2">
                {categories.map((cat) => (
                  <div
                    key={cat.id}
                    className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-slate-950 border border-slate-800 text-xs"
                  >
                    <span>{cat.icon}</span>
                    <span className="text-slate-200 font-medium">{cat.name}</span>
                    <span className="font-bold text-emerald-400">
                      {cat.points > 0 ? `+${cat.points}` : cat.points} pts
                    </span>
                  </div>
                ))}
              </div>
            </section>
          </div>
        )}

        {/* =================================================================== */}
        {/* ABA 2: FEED DE ATIVIDADES                                           */}
        {/* =================================================================== */}
        {activeTab === 'feed' && (
          <section className="space-y-3">
            {logs.length === 0 ? (
              <div className="text-center py-14 rounded-3xl bg-slate-900/50 border border-dashed border-slate-800">
                <Flame className="w-9 h-9 text-slate-600 mx-auto mb-2" />
                <p className="text-sm font-bold text-white">
                  Nenhuma pontuação registrada ainda
                </p>
                <p className="text-xs text-slate-400 mt-1">
                  Clique em &quot;Registrar Pontos&quot; para inaugurar o placar!
                </p>
              </div>
            ) : (
              logs.map((log) => {
                const canDelete = isLeader || log.user_id === currentUserId;
                return (
                  <div
                    key={log.id}
                    className="rounded-2xl bg-slate-900/90 border border-slate-800 p-4 space-y-3"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-3">
                        <div className="h-9 w-9 rounded-full bg-purple-600/20 border border-purple-500/30 flex items-center justify-center font-bold text-xs text-purple-300">
                          {log.profile.full_name[0]?.toUpperCase()}
                        </div>
                        <div>
                          <p className="text-sm font-bold text-white">
                            {log.profile.full_name}
                          </p>
                          <p className="text-[11px] text-slate-400">
                            {new Date(log.occurred_at).toLocaleString('pt-BR', {
                              day: '2-digit',
                              month: '2-digit',
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-2">
                        <span className="px-2.5 py-1 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 font-extrabold text-xs">
                          +{log.total_points} pts
                        </span>
                        {canDelete && (
                          <button
                            onClick={() => handleDeleteLog(log.id)}
                            title="Remover registro"
                            className="p-1.5 rounded-lg text-slate-500 hover:text-rose-400 hover:bg-slate-800 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    {log.note && (
                      <p className="text-xs text-slate-300 bg-slate-950/70 px-3 py-2 rounded-xl border border-slate-800/80">
                        &ldquo;{log.note}&rdquo;
                      </p>
                    )}

                    <div className="flex flex-wrap gap-1.5">
                      {log.items.map((item) => (
                        <span
                          key={item.id}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-950 border border-slate-800 text-xs text-slate-300"
                        >
                          <span>{item.category_name}</span>
                          <span className="text-slate-500">
                            ({item.base_points}
                            {item.bonus_points > 0 && (
                              <span className="text-orange-400 font-semibold">
                                +{item.bonus_points} bônus
                              </span>
                            )}
                            )
                          </span>
                        </span>
                      ))}
                    </div>
                  </div>
                );
              })
            )}
          </section>
        )}

        {/* =================================================================== */}
        {/* ABA 3: ESTATÍSTICAS E GRÁFICO DE EVOLUÇÃO                           */}
        {/* =================================================================== */}
        {activeTab === 'stats' && (
          <div className="space-y-6">
            {/* Cards de Destaques Automáticos */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
              <div className="rounded-2xl bg-slate-900 border border-slate-800 p-4">
                <div className="flex items-center gap-2 text-xs font-semibold text-purple-400">
                  <Flame className="w-4 h-4" /> Líder da Semana
                </div>
                <p className="text-base font-extrabold text-white mt-2 truncate">
                  {stats.weeklyLeader?.name ?? 'Sem dados'}
                </p>
                <p className="text-xs text-slate-400 mt-0.5">
                  {stats.weeklyLeader
                    ? `${stats.weeklyLeader.points} pts nos últimos 7 dias`
                    : 'Nenhum ponto na semana'}
                </p>
              </div>

              <div className="rounded-2xl bg-slate-900 border border-slate-800 p-4">
                <div className="flex items-center gap-2 text-xs font-semibold text-amber-400">
                  <Award className="w-4 h-4" /> Líder do Mês
                </div>
                <p className="text-base font-extrabold text-white mt-2 truncate">
                  {stats.monthlyLeader?.name ?? 'Sem dados'}
                </p>
                <p className="text-xs text-slate-400 mt-0.5">
                  {stats.monthlyLeader
                    ? `${stats.monthlyLeader.points} pts nos últimos 30 dias`
                    : 'Nenhum ponto no mês'}
                </p>
              </div>

              <div className="rounded-2xl bg-slate-900 border border-slate-800 p-4">
                <div className="flex items-center gap-2 text-xs font-semibold text-emerald-400">
                  <Layers className="w-4 h-4" /> Maior Variedade
                </div>
                <p className="text-base font-extrabold text-white mt-2 truncate">
                  {stats.mostVariety?.name ?? 'Sem dados'}
                </p>
                <p className="text-xs text-slate-400 mt-0.5">
                  {stats.mostVariety
                    ? `${stats.mostVariety.count} características distintas`
                    : 'Nenhuma categoria marcada'}
                </p>
              </div>

              <div className="rounded-2xl bg-slate-900 border border-slate-800 p-4">
                <div className="flex items-center gap-2 text-xs font-semibold text-sky-400">
                  <Star className="w-4 h-4" /> Mais Frequente
                </div>
                <p className="text-base font-extrabold text-white mt-2 truncate">
                  {stats.mostFrequentCategory?.name ?? 'Sem dados'}
                </p>
                <p className="text-xs text-slate-400 mt-0.5">
                  {stats.mostFrequentCategory
                    ? `Marcada ${stats.mostFrequentCategory.count}x no campeonato`
                    : 'Sem registros ainda'}
                </p>
              </div>
            </div>

            {/* Gráfico de Linhas: Evolução ao Longo do Tempo */}
            <section className="rounded-3xl bg-slate-900 border border-slate-800 p-5 sm:p-6 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <h3 className="text-base font-bold text-white flex items-center gap-2">
                    <TrendingUp className="w-4 h-4 text-purple-400" />
                    Evolução de Pontos (Top 5)
                  </h3>
                  <p className="text-xs text-slate-400">
                    Pontuação acumulada por data de registro
                  </p>
                </div>

                <div className="flex flex-wrap gap-3">
                  {stats.timelineSeries.map((serie) => (
                    <div
                      key={serie.user_id}
                      className="flex items-center gap-1.5 text-xs text-slate-300"
                    >
                      <span
                        className="h-2.5 w-2.5 rounded-full"
                        style={{ backgroundColor: serie.color }}
                      />
                      <span>{serie.name}</span>
                    </div>
                  ))}
                </div>
              </div>

              {stats.timelineDates.length < 2 ? (
                <div className="h-48 rounded-2xl bg-slate-950/60 border border-dashed border-slate-800 flex items-center justify-center text-xs text-slate-500 text-center px-4">
                  Registre pontos em pelo menos 2 datas diferentes para visualizar o gráfico de evolução.
                </div>
              ) : (
                <div className="w-full overflow-x-auto">
                  {(() => {
                    const width = 640;
                    const height = 220;
                    const padX = 36;
                    const padY = 24;
                    const allValues = stats.timelineSeries.flatMap(
                      (s) => s.pointsByDate
                    );
                    const maxVal = Math.max(...allValues, 10);
                    const count = stats.timelineDates.length;

                    const getX = (idx: number) =>
                      padX + (idx / (count - 1)) * (width - padX * 2);
                    const getY = (val: number) =>
                      height - padY - (val / maxVal) * (height - padY * 2);

                    return (
                      <svg
                        viewBox={`0 0 ${width} ${height}`}
                        className="w-full h-56 min-w-[460px]"
                      >
                        {/* Linhas de grade horizontais */}
                        {[0, 0.25, 0.5, 0.75, 1].map((ratio) => {
                          const y = getY(maxVal * ratio);
                          return (
                            <g key={ratio}>
                              <line
                                x1={padX}
                                y1={y}
                                x2={width - padX}
                                y2={y}
                                stroke="#1e293b"
                                strokeDasharray="4 4"
                              />
                              <text
                                x={padX - 8}
                                y={y + 4}
                                textAnchor="end"
                                className="fill-slate-500 text-[10px]"
                              >
                                {Math.round(maxVal * ratio)}
                              </text>
                            </g>
                          );
                        })}

                        {/* Rótulos das datas no eixo X */}
                        {stats.timelineDates.map((dateLabel, idx) => (
                          <text
                            key={dateLabel}
                            x={getX(idx)}
                            y={height - 6}
                            textAnchor="middle"
                            className="fill-slate-400 text-[10px]"
                          >
                            {dateLabel}
                          </text>
                        ))}

                        {/* Linhas e pontos de cada competidor */}
                        {stats.timelineSeries.map((serie) => {
                          const pointsAttr = serie.pointsByDate
                            .map((val, idx) => `${getX(idx)},${getY(val)}`)
                            .join(' ');

                          return (
                            <g key={serie.user_id}>
                              <polyline
                                fill="none"
                                stroke={serie.color}
                                strokeWidth="3"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                                points={pointsAttr}
                              />
                              {serie.pointsByDate.map((val, idx) => (
                                <circle
                                  key={idx}
                                  cx={getX(idx)}
                                  cy={getY(val)}
                                  r="4"
                                  fill={serie.color}
                                  stroke="#020617"
                                  strokeWidth="1.5"
                                />
                              ))}
                            </g>
                          );
                        })}
                      </svg>
                    );
                  })()}
                </div>
              )}
            </section>
          </div>
        )}

        {/* =================================================================== */}
        {/* ABA 4: ADMINISTRAÇÃO (VISÍVEL APENAS PARA O LÍDER)                  */}
        {/* =================================================================== */}
        {activeTab === 'admin' && isLeader && (
          <div className="space-y-6">
            {/* 1. Solicitações Pendentes */}
            {pendingMembers.length > 0 && (
              <section className="rounded-3xl bg-amber-500/10 border border-amber-500/30 p-5 space-y-3">
                <h3 className="text-sm font-bold text-amber-300 flex items-center gap-2">
                  <Users className="w-4 h-4" />
                  Solicitações Pendentes ({pendingMembers.length})
                </h3>
                <div className="space-y-2">
                  {pendingMembers.map((member) => (
                    <div
                      key={member.id}
                      className="flex items-center justify-between gap-3 p-3 rounded-2xl bg-slate-950/80 border border-slate-800"
                    >
                      <div>
                        <p className="text-sm font-bold text-white">
                          {member.profile.full_name}
                        </p>
                        <p className="text-xs text-slate-400">
                          @{member.profile.username}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          onClick={() =>
                            handleMemberDecision(member.id, 'approved')
                          }
                          className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold flex items-center gap-1 cursor-pointer"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" /> Aprovar
                        </button>
                        <button
                          onClick={() =>
                            handleMemberDecision(member.id, 'rejected')
                          }
                          className="px-3 py-1.5 rounded-xl bg-rose-600/20 hover:bg-rose-600/30 text-rose-300 border border-rose-500/30 text-xs font-semibold flex items-center gap-1 cursor-pointer"
                        >
                          <XCircle className="w-3.5 h-3.5" /> Recusar
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {/* 2. Criar Promoção / Multiplicador */}
            <section className="rounded-3xl bg-slate-900 border border-slate-800 p-5 space-y-4">
              <div>
                <h3 className="text-base font-bold text-white flex items-center gap-2">
                  <Zap className="w-4 h-4 text-orange-400" />
                  Promoções e Multiplicadores Temporários
                </h3>
                <p className="text-xs text-slate-400 mt-0.5">
                  Crie eventos relâmpago que multiplicam ou adicionam pontos extras automaticamente
                </p>
              </div>

              <form
                onSubmit={handleCreatePromotion}
                className="grid grid-cols-1 sm:grid-cols-2 gap-3"
              >
                <div className="sm:col-span-2">
                  <label className="block text-xs text-slate-400 mb-1">
                    Nome do Evento
                  </label>
                  <input
                    type="text"
                    required
                    value={promoTitle}
                    onChange={(e) => setPromoTitle(e.target.value)}
                    placeholder="Ex: Sexta do Dobro / Bônus de Fim de Semana"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-sm text-white"
                  />
                </div>

                <div>
                  <label className="block text-xs text-slate-400 mb-1">
                    Categoria Afetada
                  </label>
                  <select
                    value={promoCategoryId}
                    onChange={(e) => setPromoCategoryId(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-sm text-white"
                  >
                    <option value="all">Todas as categorias</option>
                    {categories.map((cat) => (
                      <option key={cat.id} value={cat.id}>
                        {cat.icon} {cat.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-xs text-slate-400 mb-1">
                      Tipo
                    </label>
                    <select
                      value={promoBonusType}
                      onChange={(e) =>
                        setPromoBonusType(e.target.value as BonusType)
                      }
                      className="w-full px-3 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-sm text-white"
                    >
                      <option value="multiplier">Multiplicador (x)</option>
                      <option value="flat">Pontos Extras (+)</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs text-slate-400 mb-1">
                      Valor
                    </label>
                    <input
                      type="number"
                      step="0.5"
                      min="1"
                      required
                      value={promoBonusValue}
                      onChange={(e) =>
                        setPromoBonusValue(parseFloat(e.target.value || '2'))
                      }
                      className="w-full px-3 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-sm text-white"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs text-slate-400 mb-1">
                    Início
                  </label>
                  <input
                    type="datetime-local"
                    required
                    value={promoStartsAt}
                    onChange={(e) => setPromoStartsAt(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-sm text-white"
                  />
                </div>

                <div>
                  <label className="block text-xs text-slate-400 mb-1">
                    Término
                  </label>
                  <input
                    type="datetime-local"
                    required
                    value={promoEndsAt}
                    onChange={(e) => setPromoEndsAt(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-sm text-white"
                  />
                </div>

                <div className="sm:col-span-2 flex justify-end">
                  <button
                    type="submit"
                    className="px-4 py-2.5 rounded-xl bg-orange-500 hover:bg-orange-400 text-slate-950 font-bold text-xs sm:text-sm cursor-pointer"
                  >
                    Ativar Promoção
                  </button>
                </div>
              </form>

              {promotions.length > 0 && (
                <div className="pt-3 border-t border-slate-800 space-y-2">
                  {promotions.map((p) => (
                    <div
                      key={p.id}
                      className="flex items-center justify-between p-3 rounded-xl bg-slate-950 border border-slate-800 text-xs"
                    >
                      <div>
                        <span className="font-bold text-white">{p.title}</span>{' '}
                        <span className="text-orange-400 font-semibold">
                          (
                          {p.bonus_type === 'multiplier'
                            ? `${p.bonus_value}x`
                            : `+${p.bonus_value} pts`}
                          )
                        </span>
                        <p className="text-slate-500 mt-0.5">
                          Até {new Date(p.ends_at).toLocaleString('pt-BR')}
                        </p>
                      </div>
                      <button
                        onClick={() => handleDeletePromotion(p.id)}
                        className="p-1.5 text-slate-500 hover:text-rose-400 cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* 3. Gerenciar Categorias */}
            <section className="rounded-3xl bg-slate-900 border border-slate-800 p-5 space-y-4">
              <h3 className="text-base font-bold text-white">
                Categorias e Regras de Pontuação
              </h3>

              <form onSubmit={handleAddCategory} className="flex gap-2">
                <input
                  type="text"
                  maxLength={4}
                  value={newCatIcon}
                  onChange={(e) => setNewCatIcon(e.target.value)}
                  className="w-12 px-2 py-2 rounded-xl bg-slate-950 border border-slate-800 text-center text-sm"
                />
                <input
                  type="text"
                  required
                  value={newCatName}
                  onChange={(e) => setNewCatName(e.target.value)}
                  placeholder="Nova característica..."
                  className="flex-1 px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-sm text-white"
                />
                <input
                  type="number"
                  required
                  value={newCatPoints}
                  onChange={(e) =>
                    setNewCatPoints(parseInt(e.target.value || '0', 10))
                  }
                  className="w-20 px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-sm text-emerald-400 font-bold text-right"
                />
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl bg-purple-600 hover:bg-purple-500 text-white text-xs font-bold cursor-pointer"
                >
                  Adicionar
                </button>
              </form>

              <div className="space-y-2">
                {categories.map((cat) => (
                  <div
                    key={cat.id}
                    className="flex items-center justify-between px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-sm"
                  >
                    <span>
                      {cat.icon} <strong className="text-white">{cat.name}</strong>
                    </span>
                    <div className="flex items-center gap-3">
                      <span className="font-bold text-emerald-400">
                        {cat.points} pts
                      </span>
                      <button
                        onClick={() => handleDeleteCategory(cat.id)}
                        className="text-slate-500 hover:text-rose-400 cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </section>

            {/* 4. Participantes Ativos */}
            <section className="rounded-3xl bg-slate-900 border border-slate-800 p-5 space-y-3">
              <h3 className="text-base font-bold text-white">
                Participantes Ativos ({approvedMembers.length})
              </h3>
              <div className="space-y-2">
                {approvedMembers.map((member) => (
                  <div
                    key={member.id}
                    className="flex items-center justify-between px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-sm"
                  >
                    <div>
                      <span className="font-semibold text-white">
                        {member.profile.full_name}
                      </span>{' '}
                      <span className="text-xs text-slate-500">
                        @{member.profile.username}
                      </span>
                    </div>
                    {member.user_id !== championship.leader_id ? (
                      <button
                        onClick={() => handleRemoveMember(member.id)}
                        className="inline-flex items-center gap-1 text-xs text-rose-400 hover:text-rose-300 cursor-pointer"
                      >
                        <UserMinus className="w-3.5 h-3.5" /> Expulsar
                      </button>
                    ) : (
                      <span className="text-xs text-amber-400 font-semibold">
                        Líder
                      </span>
                    )}
                  </div>
                ))}
              </div>
            </section>

            {/* 5. Configurações do Campeonato */}
            <section className="rounded-3xl bg-slate-900 border border-slate-800 p-5 space-y-4">
              <h3 className="text-base font-bold text-white flex items-center gap-2">
                <Settings className="w-4 h-4 text-slate-400" />
                Configurações da Sala
              </h3>
              <form onSubmit={handleSaveSettings} className="space-y-3">
                <input
                  type="text"
                  required
                  value={editTitle}
                  onChange={(e) => setEditTitle(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-sm text-white"
                />
                <textarea
                  rows={2}
                  value={editDescription}
                  onChange={(e) => setEditDescription(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-sm text-white"
                />
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setEditVisibility('private')}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1 border cursor-pointer ${
                        editVisibility === 'private'
                          ? 'bg-purple-600/20 border-purple-500 text-purple-200'
                          : 'bg-slate-950 border-slate-800 text-slate-400'
                      }`}
                    >
                      <Lock className="w-3.5 h-3.5" /> Privado
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditVisibility('public')}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1 border cursor-pointer ${
                        editVisibility === 'public'
                          ? 'bg-emerald-600/20 border-emerald-500 text-emerald-200'
                          : 'bg-slate-950 border-slate-800 text-slate-400'
                      }`}
                    >
                      <Globe className="w-3.5 h-3.5" /> Público
                    </button>
                  </div>

                  <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={editFeedEnabled}
                      onChange={(e) => setEditFeedEnabled(e.target.checked)}
                      className="accent-purple-600"
                    />
                    Feed ativo
                  </label>
                </div>

                <div className="pt-2 flex items-center justify-between">
                  <button
                    type="button"
                    onClick={handleDeleteChampionship}
                    className="text-xs font-semibold text-rose-400 hover:text-rose-300 cursor-pointer"
                  >
                    Excluir Campeonato
                  </button>
                  <button
                    type="submit"
                    disabled={savingSettings}
                    className="px-4 py-2 rounded-xl bg-purple-600 hover:bg-purple-500 text-white text-xs font-bold cursor-pointer"
                  >
                    {savingSettings ? 'Salvando...' : 'Salvar Alterações'}
                  </button>
                </div>
              </form>
            </section>
          </div>
        )}
      </main>

      {/* ===================================================================== */}
      {/* MODAL DE CHECK-IN (REGISTRAR PONTOS)                                  */}
      {/* ===================================================================== */}
      {showCheckinModal && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-slate-900 border border-slate-800 rounded-3xl max-w-lg w-full p-6 my-8 space-y-5 shadow-2xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-xl font-bold text-white">Registrar Pontos</h3>
                <p className="text-xs text-slate-400">
                  Selecione as características conquistadas
                </p>
              </div>
              <button
                onClick={() => setShowCheckinModal(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSubmitCheckin} className="space-y-4">
              {/* Lista de Características Selecionáveis */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {categories.map((cat) => {
                  const selected = selectedCategoryIds.includes(cat.id);
                  return (
                    <button
                      type="button"
                      key={cat.id}
                      onClick={() => toggleCategorySelection(cat.id)}
                      className={`p-3 rounded-2xl border text-left flex items-center justify-between transition-all cursor-pointer ${
                        selected
                          ? 'bg-emerald-500/15 border-emerald-500 text-white shadow-md shadow-emerald-500/10'
                          : 'bg-slate-950 border-slate-800 text-slate-300 hover:border-slate-700'
                      }`}
                    >
                      <span className="text-xs sm:text-sm font-semibold flex items-center gap-2 truncate">
                        <span>{cat.icon}</span>
                        <span className="truncate">{cat.name}</span>
                      </span>
                      <span
                        className={`text-xs font-extrabold ml-2 shrink-0 ${
                          selected ? 'text-emerald-300' : 'text-slate-400'
                        }`}
                      >
                        {cat.points > 0 ? `+${cat.points}` : cat.points}
                      </span>
                    </button>
                  );
                })}
              </div>

              {/* Data/Hora e Nota Opcional */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-semibold text-slate-400 mb-1 flex items-center gap-1">
                    <Calendar className="w-3.5 h-3.5" /> Data e Hora
                  </label>
                  <input
                    type="datetime-local"
                    value={checkinDate}
                    onChange={(e) => setCheckinDate(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-400 mb-1">
                    Nota / Observação (opcional)
                  </label>
                  <input
                    type="text"
                    value={checkinNote}
                    onChange={(e) => setCheckinNote(e.target.value)}
                    placeholder="Ex: Rolê de sexta!"
                    className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white"
                  />
                </div>
              </div>

              {/* Resumo Automático com Multiplicadores */}
              <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800 space-y-2">
                <div className="flex items-center justify-between text-xs text-slate-400">
                  <span>Pontos base:</span>
                  <span className="font-semibold text-slate-200">
                    {checkinPreview.total_base} pts
                  </span>
                </div>
                {checkinPreview.total_bonus > 0 && (
                  <div className="flex items-center justify-between text-xs text-orange-400">
                    <span className="flex items-center gap-1">
                      <Zap className="w-3.5 h-3.5" /> Bônus de promoção ativa:
                    </span>
                    <span className="font-bold">
                      +{checkinPreview.total_bonus} pts
                    </span>
                  </div>
                )}
                <div className="pt-2 border-t border-slate-800 flex items-center justify-between">
                  <span className="text-sm font-bold text-white">
                    Total a Somar:
                  </span>
                  <span className="text-xl font-extrabold text-emerald-400">
                    +{checkinPreview.total_points} pts
                  </span>
                </div>
              </div>

              <button
                type="submit"
                disabled={
                  submittingCheckin || selectedCategoryIds.length === 0
                }
                className="w-full py-3 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-600 hover:from-emerald-400 hover:to-teal-500 disabled:opacity-40 text-slate-950 font-extrabold text-sm shadow-lg shadow-emerald-500/20 transition-all cursor-pointer"
              >
                {submittingCheckin
                  ? 'Registrando...'
                  : `Confirmar (+${checkinPreview.total_points} pts)`}
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}