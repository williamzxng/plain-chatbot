import type { Usage } from "./analytics";
type Answer = {
  reply?:string; error?:string; usage?:Usage; dropped?:number;
  status?: "complete" | "stopped" | "interrupted" | "capped";
};
export type Turn = Answer & {
  question: string;
  prior?: Answer[];
  selectedVersion?: number;
};
export function beginAttempt(turns: Turn[], question:string, replace:boolean) {
  const previous = replace ? turns.at(-1) : undefined;
  const preceding = replace ? turns.slice(0,-1) : turns;
  const turn: Turn = {question};
  if (previous) {
    const {reply, error, status, usage, dropped} = previous;
    turn.prior = [...(previous.prior ?? []), {reply, error, status, usage, dropped}];
  }
  return {preceding, turn};
}
export function versions(turn: Turn): Answer[] {
  // Older builds saved only usage for previous attempts.
  return [...(turn.prior ?? []).filter(answer => answer.reply || answer.error), turn];
}

export function selectedAnswer(turn: Turn) {
  return turn.selectedVersion === undefined ? turn : versions(turn)[turn.selectedVersion] ?? turn;
}

export function contextHistory(turns: Turn[]) {
  return turns.flatMap(turn => {
    const answer = selectedAnswer(turn);
    return answer.reply && !answer.error && answer.status !== "stopped" && answer.status !== "interrupted"
      ? [{role:"user",content:turn.question}, {role:"assistant",content:answer.reply}] : [];
  });
}
