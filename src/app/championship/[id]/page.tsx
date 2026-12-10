import { Suspense } from 'react';
import ChampionshipClient from './ChampionshipClient';

async function ChampionshipLoader({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <ChampionshipClient championshipId={id} />;
}

export default function ChampionshipPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-slate-950 text-slate-100 p-4 max-w-5xl mx-auto space-y-4">
          <div className="h-14 rounded-2xl bg-slate-900 animate-pulse" />
          <div className="h-40 rounded-3xl bg-slate-900 animate-pulse" />
          <div className="h-64 rounded-3xl bg-slate-900 animate-pulse" />
        </div>
      }
    >
      <ChampionshipLoader params={params} />
    </Suspense>
  );
}