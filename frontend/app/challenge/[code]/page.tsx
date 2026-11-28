import { ChallengeGame } from '../../../components/challenge-game';

export default async function Page({ params }: PageProps<'/challenge/[code]'>) {
  const { code } = await params;
  return <main className="game-shell mx-auto"><ChallengeGame key={code} code={code} /></main>;
}
