import ChampionshipClient from './ChampionshipClient';

export const dynamic = 'force-dynamic';

export default async function ChampionshipPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <ChampionshipClient championshipId={id} />;
}