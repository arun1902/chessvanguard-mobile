import { Chess, type Square } from 'chess.js';
import { SymbolView } from 'expo-symbols';
import { router, useLocalSearchParams, type Href } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { buildSquareStyles, PuzzleChessboard } from '@/components/puzzles/puzzle-chessboard';
import { PrimaryButton, StudentCard, StudentPage } from '@/components/student/student-page';
import { Brand } from '@/constants/brand';
import { useAuth } from '@/features/auth/session';
import {
  isExpectedUci,
  playUCIMove,
  resolvePuzzleStart,
  trySafeMove,
} from '@/features/puzzles/chessUciHelper';
import { difficultyFromRating, formatThemeLabel } from '@/features/puzzles/difficulty';
import { parseSharedPuzzle } from '@/features/puzzles/parsers';
import {
  getNextUnsolvedQueueItem,
  getPlayQueue,
  markQueueItemSolved,
  setPlayQueue,
} from '@/features/puzzles/play-queue';
import type { SharedPuzzleDetail } from '@/features/puzzles/types';
import { api } from '@/services/api';
import { ApiError } from '@/features/auth/types';

const AUTO_PLAY_DELAY = 400;
const WRONG_MOVE_DELAY = 550;

function asParam(value: string | string[] | undefined): string | undefined {
  if (Array.isArray(value)) return value[0];
  return value;
}

function formatElapsed(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export default function PuzzlePlayScreen() {
  const { user } = useAuth();
  const params = useLocalSearchParams<{
    puzzleId: string;
    assignmentRowId?: string;
    mode?: string;
    batchId?: string;
  }>();

  const puzzleId = asParam(params.puzzleId) ?? '';
  const assignmentRowId = asParam(params.assignmentRowId);
  const batchId = asParam(params.batchId);
  const isPracticeMode = asParam(params.mode) === 'practice' || !assignmentRowId;

  const [puzzle, setPuzzle] = useState<SharedPuzzleDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [game, setGame] = useState<Chess | null>(null);
  const [fen, setFen] = useState('');
  const [solutionMoves, setSolutionMoves] = useState<string[]>([]);
  const [moveIndex, setMoveIndex] = useState(1);
  const [boardOrientation, setBoardOrientation] = useState<'white' | 'black'>('white');
  const [solved, setSolved] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [selectedSquare, setSelectedSquare] = useState<string | null>(null);
  const [legalDestinations, setLegalDestinations] = useState<string[]>([]);
  const [lastMove, setLastMove] = useState<{ from: string; to: string } | null>(null);
  const [wrongSquare, setWrongSquare] = useState<string | null>(null);
  const [interactionLocked, setInteractionLocked] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [saveStatus, setSaveStatus] = useState<'idle' | 'saving' | 'saved' | 'failed'>('idle');
  const [backgroundPaused, setBackgroundPaused] = useState(false);

  const elapsedRef = useRef(0);
  const wrongMoveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const opponentTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const applyPuzzleBoard = useCallback((next: SharedPuzzleDetail) => {
    if (wrongMoveTimerRef.current) clearTimeout(wrongMoveTimerRef.current);
    if (opponentTimerRef.current) clearTimeout(opponentTimerRef.current);
    setInteractionLocked(false);
    setWrongSquare(null);
    setSelectedSquare(null);
    setLegalDestinations([]);
    setFeedback('');
    setSolved(false);
    setSaveStatus('idle');
    setElapsedSec(0);
    elapsedRef.current = 0;

    const moves = next.moves.split(' ').filter(Boolean);
    const start = resolvePuzzleStart(next.fen, moves);
    setBoardOrientation(start.game.turn() === 'b' ? 'black' : 'white');
    setGame(start.game);
    setFen(start.game.fen());
    setSolutionMoves(moves);
    setMoveIndex(start.moveIndex);
    setLastMove(start.lastMove);
  }, []);

  const fetchPuzzle = useCallback(async () => {
    try {
      const raw = await (puzzleId
        ? api.puzzles.getById(puzzleId)
        : Promise.reject(new ApiError('Missing puzzle id.', 400)));
      const parsed = parseSharedPuzzle(raw);
      if (!parsed) throw new ApiError('Puzzle data is incomplete.', 500);
      setError(null);
      setPuzzle(parsed);
      applyPuzzleBoard(parsed);
    } catch (err) {
      const message =
        err instanceof ApiError ? err.message : 'Unable to load this puzzle. Try again.';
      setError(message);
      setPuzzle(null);
    } finally {
      setLoading(false);
    }
  }, [puzzleId, applyPuzzleBoard]);

  const loadPuzzle = useCallback(() => {
    setLoading(true);
    setError(null);
    void fetchPuzzle();
  }, [fetchPuzzle]);

  useEffect(() => {
    void (async () => {
      await fetchPuzzle();
    })();
  }, [fetchPuzzle]);

  const resetPuzzle = useCallback(() => {
    if (!puzzle) return;
    applyPuzzleBoard(puzzle);
  }, [puzzle, applyPuzzleBoard]);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      setBackgroundPaused(state !== 'active');
    });
    return () => sub.remove();
  }, []);

  useEffect(() => {
    const shouldTrack = Boolean(assignmentRowId || isPracticeMode);
    if (!puzzle || solved || backgroundPaused || !shouldTrack) return;
    const id = setInterval(() => {
      setElapsedSec((prev) => {
        const next = Math.min(86400, prev + 1);
        elapsedRef.current = next;
        return next;
      });
    }, 1000);
    return () => clearInterval(id);
  }, [puzzle, solved, backgroundPaused, assignmentRowId, isPracticeMode]);

  useEffect(() => {
    return () => {
      if (wrongMoveTimerRef.current) clearTimeout(wrongMoveTimerRef.current);
      if (opponentTimerRef.current) clearTimeout(opponentTimerRef.current);
    };
  }, []);

  const persistHomework = useCallback(
    async (rowId: string, solvedValue: boolean, timeTaken: number, silent = false) => {
      if (user?.role !== 'Student') return;
      if (solvedValue && !silent) setSaveStatus('saving');
      try {
        await api.assignments.recordAttempt(rowId, {
          solved: solvedValue,
          time_taken: Math.floor(Math.max(0, Math.min(86400, timeTaken))),
        });
        if (solvedValue && !silent) setSaveStatus('saved');
      } catch {
        if (!silent) setSaveStatus('failed');
      }
    },
    [user?.role]
  );

  const persistTraining = useCallback(
    async (id: string, solvedValue: boolean, timeTaken: number) => {
      if (user?.role !== 'Student') return;
      try {
        await api.puzzles.recordTrainingAttempt({
          puzzleId: id,
          solved: solvedValue,
          time_taken: Math.floor(Math.max(0, Math.min(86400, timeTaken))),
        });
      } catch {
        // Practice attempts are best-effort.
      }
    },
    [user?.role]
  );

  const completeSolved = useCallback(async () => {
    setSolved(true);
    setFeedback('Awesome! You solved it!');
    markQueueItemSolved(puzzle?.id || puzzleId);
    const timeTaken = elapsedRef.current;
    // Await save so quest progress is updated before the student navigates back.
    if (assignmentRowId) {
      await persistHomework(assignmentRowId, true, timeTaken);
    } else if (isPracticeMode && puzzle) {
      await persistTraining(puzzle.id || puzzleId, true, timeTaken);
    }
  }, [
    puzzle,
    puzzleId,
    assignmentRowId,
    isPracticeMode,
    persistHomework,
    persistTraining,
  ]);

  const playOpponentMove = useCallback(
    (currentGame: Chess, idx: number, moves: string[]) => {
      setInteractionLocked(true);
      setSelectedSquare(null);
      setLegalDestinations([]);
      opponentTimerRef.current = setTimeout(() => {
        const g = new Chess(currentGame.fen());
        const uci = moves[idx];
        const played = playUCIMove(g, uci);
        if (!played) {
          // Broken puzzle continuation — don't leave the player stuck.
          void completeSolved();
          setInteractionLocked(false);
          opponentTimerRef.current = null;
          return;
        }
        setGame(g);
        setFen(g.fen());
        setMoveIndex(idx + 1);
        setLastMove({ from: uci.slice(0, 2), to: uci.slice(2, 4) });
        setInteractionLocked(false);
        opponentTimerRef.current = null;
      }, AUTO_PLAY_DELAY);
    },
    [completeSolved]
  );

  const attemptMove = useCallback(
    (from: string, to: string): boolean => {
      if (!game || solved || interactionLocked) return false;

      const previousFen = game.fen();
      const previousLastMove = lastMove;
      const g = new Chess(previousFen);
      const move = trySafeMove(g, from, to);
      if (!move) return false;

      setSelectedSquare(null);
      setLegalDestinations([]);

      const uci = from + to + (move.promotion ?? '');
      const expected = solutionMoves[moveIndex];
      const correct = isExpectedUci(uci, expected);

      if (correct) {
        setGame(g);
        setFen(g.fen());
        setLastMove({ from, to });
        setWrongSquare(null);
        setFeedback('');

        const nextIndex = moveIndex + 1;
        if (nextIndex >= solutionMoves.length) {
          void completeSolved();
        } else {
          setMoveIndex(nextIndex);
          playOpponentMove(g, nextIndex, solutionMoves);
        }
        return true;
      }

      // Show the wrong move briefly, then snap the piece back.
      setInteractionLocked(true);
      setFen(g.fen());
      setLastMove({ from, to });
      setWrongSquare(to);
      setFeedback('Not quite — try again');
      const timeTaken = elapsedRef.current;
      if (assignmentRowId) {
        void persistHomework(assignmentRowId, false, timeTaken, true);
      } else if (isPracticeMode && puzzle) {
        void persistTraining(puzzle.id || puzzleId, false, timeTaken);
      }

      wrongMoveTimerRef.current = setTimeout(() => {
        setFen(previousFen);
        setLastMove(previousLastMove);
        setWrongSquare(null);
        setInteractionLocked(false);
        wrongMoveTimerRef.current = null;
      }, WRONG_MOVE_DELAY);

      return false;
    },
    [
      game,
      lastMove,
      solved,
      interactionLocked,
      solutionMoves,
      moveIndex,
      assignmentRowId,
      isPracticeMode,
      puzzle,
      puzzleId,
      persistHomework,
      persistTraining,
      playOpponentMove,
      completeSolved,
    ]
  );

  const selectOwnPiece = useCallback((square: string, current: Chess) => {
    const piece = current.get(square as Square);
    if (!piece || piece.color !== current.turn()) {
      setSelectedSquare(null);
      setLegalDestinations([]);
      return;
    }
    const legal = current.moves({ square: square as Square, verbose: true }) as { to: string }[];
    setSelectedSquare(square);
    setLegalDestinations(legal.map((m) => m.to));
  }, []);

  const onSquarePress = useCallback(
    (square: string) => {
      if (!game || solved || interactionLocked) return;

      if (selectedSquare) {
        if (selectedSquare === square) {
          setSelectedSquare(null);
          setLegalDestinations([]);
          return;
        }

        // Capture / move attempt (includes tapping an opponent piece on a legal square).
        const moved = attemptMove(selectedSquare, square);
        if (moved) return;

        // If that was not a legal move from the selected piece, switch selection
        // when the tap is on another of the player's pieces.
        const piece = game.get(square as Square);
        if (piece && piece.color === game.turn()) {
          selectOwnPiece(square, game);
        } else if (!wrongSquare) {
          // Illegal destination (and not in the middle of a wrong-move flash).
          setSelectedSquare(null);
          setLegalDestinations([]);
        }
        return;
      }

      selectOwnPiece(square, game);
    },
    [game, solved, interactionLocked, selectedSquare, attemptMove, selectOwnPiece, wrongSquare]
  );

  const squareStyles = useMemo(
    () =>
      buildSquareStyles({
        selectedSquare,
        lastMove,
        wrongSquare,
        legalDestinations,
      }),
    [selectedSquare, lastMove, wrongSquare, legalDestinations]
  );

  const sideToMove = game?.turn() === 'b' ? 'Black' : 'White';
  const themes = (puzzle?.themes ?? []).slice(0, 4).map(formatThemeLabel);
  const difficulty = difficultyFromRating(puzzle?.rating ?? null);
  const queue = getPlayQueue();
  const queueTotal = queue.items.length;
  const queueSolved = queue.items.filter((item) => item.isSolved).length;
  const progressPercent =
    queueTotal > 0 ? Math.min(100, Math.round((queueSolved / queueTotal) * 100)) : 0;
  const progressLabel =
    queueTotal > 0 ? `Solved ${queueSolved} of ${queueTotal}` : 'Practice puzzle';

  return (
    <StudentPage title="Puzzle" subtitle="Solve the position">
      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator color={Brand.gold} />
          <Text style={styles.muted}>Loading puzzle…</Text>
        </View>
      ) : error ? (
        <StudentCard style={styles.card}>
          <Text style={styles.error}>{error}</Text>
          <PrimaryButton label="Retry" onPress={() => void loadPuzzle()} />
          <PrimaryButton label="Back" onPress={() => router.back()} />
        </StudentCard>
      ) : puzzle && game ? (
        <>
          <PuzzleChessboard
            fen={fen}
            boardOrientation={boardOrientation}
            allowInteraction={!solved && !interactionLocked}
            squareStyles={squareStyles}
            onSquarePress={onSquarePress}
            onPieceDrop={attemptMove}
          />

          <View style={styles.instructionCard}>
            <View style={styles.instructionIcon}>
              <SymbolView
                name={{ ios: 'trophy.fill', android: 'emoji_events', web: 'emoji_events' }}
                size={18}
                tintColor={Brand.gold}
              />
            </View>
            <View style={styles.instructionCopy}>
              <Text style={styles.instructionTitle}>
                Find the best move for {sideToMove}!
              </Text>
              <Text style={styles.instructionBody}>
                Tap a piece, then tap where it should go.
              </Text>
              {feedback ? (
                <Text
                  style={[
                    styles.feedback,
                    solved ? styles.feedbackOk : styles.feedbackBad,
                  ]}>
                  {feedback}
                </Text>
              ) : null}
              {saveStatus === 'saving' ? (
                <Text style={styles.muted}>Saving progress…</Text>
              ) : null}
              {saveStatus === 'saved' ? (
                <Text style={styles.feedbackOk}>Progress saved</Text>
              ) : null}
              {saveStatus === 'failed' ? (
                <Pressable
                  onPress={() => {
                    if (!assignmentRowId) return;
                    void persistHomework(assignmentRowId, true, elapsedRef.current);
                  }}>
                  <Text style={styles.feedbackBad}>Save failed — tap to retry</Text>
                </Pressable>
              ) : null}
            </View>
          </View>

          <StudentCard style={styles.statsCard}>
            <View style={styles.progressHeader}>
              <Text style={styles.progressLabel}>{progressLabel}</Text>
              {queueTotal > 0 ? (
                <Text style={styles.progressPct}>{progressPercent}%</Text>
              ) : null}
            </View>
            {queueTotal > 0 ? (
              <View style={styles.progressTrack}>
                <View style={[styles.progressFill, { width: `${progressPercent}%` }]} />
              </View>
            ) : null}

            <View style={styles.ratingRow}>
              <SymbolView
                name={{ ios: 'star.fill', android: 'star', web: 'star' }}
                size={16}
                tintColor={Brand.gold}
              />
              <Text style={styles.ratingText}>
                {puzzle.rating ?? '—'}
                {difficulty ? `  •  ${difficulty}` : ''}
              </Text>
            </View>

            {themes.length ? (
              <View style={styles.themeRow}>
                {themes.map((theme) => (
                  <View key={theme} style={styles.themePill}>
                    <Text style={styles.themePillText}>{theme}</Text>
                  </View>
                ))}
              </View>
            ) : null}

            <Text style={styles.timeLabel}>
              Your time <Text style={styles.timeValue}>{formatElapsed(elapsedSec)}</Text>
            </Text>
          </StudentCard>

          <Pressable
            onPress={resetPuzzle}
            style={styles.resetBtn}
            accessibilityRole="button"
            accessibilityLabel="Reset puzzle">
            <SymbolView
              name={{ ios: 'arrow.counterclockwise', android: 'refresh', web: 'refresh' }}
              size={16}
              tintColor={Brand.gold}
            />
            <Text style={styles.resetText}>Reset Puzzle</Text>
          </Pressable>

          {solved ? (
            <View style={styles.actions}>
              {getNextUnsolvedQueueItem() ? (
                <PrimaryButton
                  label="Next puzzle"
                  onPress={() => {
                    const next = getNextUnsolvedQueueItem();
                    if (!next) return;
                    setPlayQueue(getPlayQueue().items, next.index, next.batchId);
                    const params = new URLSearchParams();
                    if (next.item.assignmentRowId) {
                      params.set('assignmentRowId', next.item.assignmentRowId);
                    }
                    if (next.batchId || batchId) {
                      params.set('batchId', next.batchId || batchId || '');
                    }
                    if (!next.item.assignmentRowId) params.set('mode', 'practice');
                    const qs = params.toString();
                    router.replace(
                      (`/puzzles/play/${next.item.puzzleId}${qs ? `?${qs}` : ''}`) as Href
                    );
                  }}
                />
              ) : null}
              <PrimaryButton
                label={batchId ? 'Back to quest' : 'Back to puzzles'}
                onPress={() => {
                  if (batchId) router.replace(`/puzzles/quest/${batchId}` as Href);
                  else router.replace('/puzzles');
                }}
              />
            </View>
          ) : null}
        </>
      ) : null}
    </StudentPage>
  );
}

const styles = StyleSheet.create({
  center: {
    alignItems: 'center',
    gap: 10,
    paddingVertical: 40,
  },
  muted: {
    color: Brand.subtitle,
    fontSize: 13,
  },
  card: {
    gap: 12,
  },
  error: {
    color: Brand.error,
    fontSize: 14,
    fontWeight: '600',
  },
  instructionCard: {
    flexDirection: 'row',
    gap: 12,
    alignItems: 'flex-start',
    backgroundColor: Brand.white,
    borderRadius: 16,
    borderWidth: 1.5,
    borderColor: Brand.gold,
    padding: 14,
  },
  instructionIcon: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: '#FFF8E7',
    alignItems: 'center',
    justifyContent: 'center',
  },
  instructionCopy: {
    flex: 1,
    gap: 4,
    minWidth: 0,
  },
  instructionTitle: {
    color: Brand.navy,
    fontSize: 15,
    fontWeight: '800',
    lineHeight: 20,
  },
  instructionBody: {
    color: Brand.subtitle,
    fontSize: 13,
    lineHeight: 18,
  },
  statsCard: {
    gap: 12,
  },
  progressHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  progressLabel: {
    color: Brand.navy,
    fontSize: 14,
    fontWeight: '700',
  },
  progressPct: {
    color: Brand.subtitle,
    fontSize: 12,
    fontWeight: '700',
  },
  progressTrack: {
    height: 8,
    borderRadius: 999,
    backgroundColor: Brand.inputBackground,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    borderRadius: 999,
    backgroundColor: Brand.gold,
  },
  ratingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  ratingText: {
    color: Brand.navy,
    fontSize: 14,
    fontWeight: '700',
  },
  themeRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  themePill: {
    borderRadius: 999,
    backgroundColor: Brand.inputBackground,
    borderWidth: 1,
    borderColor: Brand.border,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  themePillText: {
    color: Brand.navySoft,
    fontSize: 12,
    fontWeight: '600',
  },
  timeLabel: {
    color: Brand.subtitle,
    fontSize: 13,
  },
  timeValue: {
    color: Brand.navy,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  resetBtn: {
    minHeight: 48,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: Brand.gold,
    backgroundColor: Brand.white,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  resetText: {
    color: Brand.navy,
    fontSize: 15,
    fontWeight: '800',
  },
  feedback: {
    marginTop: 4,
    fontSize: 13,
    fontWeight: '700',
  },
  feedbackOk: {
    color: '#15803D',
  },
  feedbackBad: {
    color: Brand.error,
  },
  actions: {
    gap: 10,
  },
});
