import { Chess, type Move, type Square } from 'chess.js';

export function trySafeMove(game: Chess, from: string, to: string): Move | null {
  const legal = game.moves({ square: from as Square, verbose: true }) as Move[];
  const match = legal.find((m) => m.to === to);
  if (!match) return null;

  try {
    return game.move({
      from,
      to,
      promotion: match.promotion ?? undefined,
    });
  } catch {
    return null;
  }
}

export function playUCIMove(game: Chess, uciMove: string): Move | null {
  const from = uciMove.slice(0, 2);
  const to = uciMove.slice(2, 4);
  const promotion = uciMove.length > 4 ? uciMove.slice(4) : undefined;

  try {
    return game.move({ from, to, promotion });
  } catch {
    return null;
  }
}

export function isLegalUci(game: Chess, uciMove: string): boolean {
  if (!uciMove || uciMove.length < 4) return false;
  const from = uciMove.slice(0, 2) as Square;
  const to = uciMove.slice(2, 4);
  const promotion = uciMove.length > 4 ? uciMove[4] : undefined;
  const legal = game.moves({ square: from, verbose: true }) as Move[];
  return legal.some((m) => m.to === to && (!promotion || m.promotion === promotion));
}

export type PuzzleStart = {
  game: Chess;
  moveIndex: number;
  lastMove: { from: string; to: string } | null;
};

/**
 * Lichess format: FEN is before the opponent move; moves[0] is auto-played, player finds moves[1].
 * Player-first format: FEN is already the player's turn; moves[0] is the solution.
 * Prefer Lichess when the post-setup player move is legal; otherwise fall back.
 */
export function resolvePuzzleStart(fen: string, moves: string[]): PuzzleStart {
  const base = new Chess(fen);

  if (moves.length >= 2) {
    const afterSetup = new Chess(fen);
    const setup = playUCIMove(afterSetup, moves[0]);
    if (setup && isLegalUci(afterSetup, moves[1])) {
      return {
        game: afterSetup,
        moveIndex: 1,
        lastMove: { from: moves[0].slice(0, 2), to: moves[0].slice(2, 4) },
      };
    }
  }

  if (moves.length >= 1 && isLegalUci(base, moves[0])) {
    return {
      game: base,
      moveIndex: 0,
      lastMove: null,
    };
  }

  // Broken line — still show the FEN so the board is playable.
  return {
    game: base,
    moveIndex: 0,
    lastMove: null,
  };
}

export function isExpectedUci(played: string, expected: string | undefined): boolean {
  if (!expected) return false;
  return (
    played === expected ||
    played.slice(0, 4) === expected ||
    played.slice(0, 4) + 'q' === expected ||
    expected.slice(0, 4) === played.slice(0, 4)
  );
}
