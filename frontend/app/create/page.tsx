import { ChallengeEditor } from '../../components/challenge-editor';

export default function Page() {
  return (
    <main className="game-shell mx-auto">
      <header className="game-heading"><h1>Create Your Challenge</h1></header>
      <ChallengeEditor />
    </main>
  );
}
