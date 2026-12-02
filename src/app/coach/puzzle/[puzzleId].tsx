import { Chess, type Square } from 'chess.js';
import { SymbolView } from 'expo-symbols';
import { useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { CoachCard, CoachPage, PrimaryButton } from '@/components/coach/coach-page';
import { buildSquareStyles, PuzzleChessboard } from '@/components/puzzles/puzzle-chessboard';
import { Brand } from '@/constants/brand';
import {
  buildSolutionSteps,
  isExpectedUci,
  playUCIMove,
  resolvePuzzleStart,
  trySafeMove,
} from '@/features/puzzles/chessUciHelper';
import { difficultyFromRating, formatThemeLabel } from '@/features/puzzles/difficulty';
import { parseSharedPuzzle } from '@/features/puzzles/parsers';
import type { SharedPuzzleDetail } from '@/features/puzzles/types';
import { ApiError } from '@/features/auth/types';
import { api } from '@/services/api';

const AUTO_PLAY_DELAY = 400;
const SOLUTION_STEP_DELAY = 1000;
const WRONG_MOVE_DELAY = 550;

type Mode = 'solve' | 'solution';

function asParam(value: string | string[] | undefined): string | undefined {
  if (Array.isArray(value)) return value[0];
  return value;
}

function dedupeThemes(themes: string[]): string[] {
  return themes.filter(
    (theme) =>
      !themes.some(
        (other) =>
          other !== theme &&
          other.toLowerCase().startsWith(theme.toLowerCase()) &&
          other.length > theme.length,
      ),
  );
}

export default function CoachPuzzleViewScreen() {
  const params = useLocalSearchParams<{ puzzleId: string }>();
  const puzzleId = asParam(params.puzzleId) ?? '';

  const [puzzle, setPuzzle] = useState<SharedPuzzleDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [mode, setMode] = useState<Mode>('solve');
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

  const [solutionPaused, setSolutionPaused] = useState(false);
  const [solutionStep, setSolutionStep] = useState(0);
  const [solutionReplayKey, setSolutionReplayKey] = useState(0);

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
    setMode('solve');
    setSolutionPaused(false);
    setSolutionStep(0);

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
      if (!puzzleId) throw new ApiError('Missing puzzle id.', 400);
      const raw = await api.puzzles.getById(puzzleId);
      const parsed = parseSharedPuzzle(raw);
      if (!parsed) throw new ApiError('Puzzle data is incomplete.', 500);
      setError(null);
      setPuzzle(parsed);
      applyPuzzleBoard(parsed);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to load this puzzle.');
      setPuzzle(null);
    } finally {
      setLoading(false);
    }
  }, [puzzleId, applyPuzzleBoard]);

  useEffect(() => {
    setLoading(true);
    void fetchPuzzle();
  }, [fetchPuzzle]);

  useEffect(() => {
    return () => {
      if (wrongMoveTimerRef.current) clearTimeout(wrongMoveTimerRef.current);
      if (opponentTimerRef.current) clearTimeout(opponentTimerRef.current);
    };
  }, []);

  const resetPuzzle = useCallback(() => {
    if (!puzzle) return;
    applyPuzzleBoard(puzzle);
  }, [puzzle, applyPuzzleBoard]);

  const solutionSteps = useMemo(() => {
    if (!puzzle) return [];
    return buildSolutionSteps(puzzle.fen, puzzle.moves.split(' ').filter(Boolean));
  }, [puzzle]);

  const playerColor = useMemo(() => {
    if (solutionSteps.length < 2) return null;
    return solutionSteps[1]?.color ?? null;
  }, [solutionSteps]);

  const sideToMoveLabel = useMemo(() => {
    if (playerColor === 'white') return 'White';
    if (playerColor === 'black') return 'Black';
    return game?.turn() === 'b' ? 'Black' : 'White';
  }, [playerColor, game]);

  const themes = useMemo(() => {
    if (!puzzle?.themes?.length) return [];
    return dedupeThemes(puzzle.themes).slice(0, 4).map(formatThemeLabel);
  }, [puzzle]);

  const difficulty = difficultyFromRating(puzzle?.rating ?? null);

  // Auto-play solution when in solution mode.
  useEffect(() => {
    if (mode !== 'solution' || solutionPaused || !puzzle) return;

    const moves = puzzle.moves.split(' ').filter(Boolean);
    const startGame = new Chess(puzzle.fen);
    setGame(startGame);
    setFen(startGame.fen());
    setLastMove(null);
    setSelectedSquare(null);
    setLegalDestinations([]);
    setWrongSquare(null);
    setSolved(false);
    setFeedback('');
    let step = 0;

    const interval = setInterval(() => {
      if (step >= moves.length) {
        clearInterval(interval);
        return;
      }
      const uci = moves[step]!;
      playUCIMove(startGame, uci);
      setGame(new Chess(startGame.fen()));
      setFen(startGame.fen());
      setLastMove({ from: uci.slice(0, 2), to: uci.slice(2, 4) });
      setSolutionStep(step + 1);
      step += 1;
    }, SOLUTION_STEP_DELAY);

    return () => clearInterval(interval);
  }, [mode, solutionPaused, puzzle, solutionReplayKey]);

  const completeSolved = useCallback(() => {
    setSolved(true);
    setFeedback('Awesome! You solved it!');
  }, []);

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
          completeSolved();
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
    [completeSolved],
  );

  const attemptMove = useCallback(
    (from: string, to: string): boolean => {
      if (mode !== 'solve' || !game || solved || interactionLocked) return false;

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
          completeSolved();
        } else {
          setMoveIndex(nextIndex);
          playOpponentMove(g, nextIndex, solutionMoves);
        }
        return true;
      }

      setInteractionLocked(true);
      setFen(g.fen());
      setLastMove({ from, to });
      setWrongSquare(to);
      setFeedback('Not quite — try again');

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
      mode,
      game,
      lastMove,
      solved,
      interactionLocked,
      solutionMoves,
      moveIndex,
      playOpponentMove,
      completeSolved,
    ],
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
      if (mode !== 'solve' || !game || solved || interactionLocked) return;

      if (selectedSquare) {
        if (selectedSquare === square) {
          setSelectedSquare(null);
          setLegalDestinations([]);
          return;
        }
        const moved = attemptMove(selectedSquare, square);
        if (moved) return;
        const piece = game.get(square as Square);
        if (piece && piece.color === game.turn()) {
          selectOwnPiece(square, game);
        } else if (!wrongSquare) {
          setSelectedSquare(null);
          setLegalDestinations([]);
        }
        return;
      }

      selectOwnPiece(square, game);
    },
    [
      mode,
      game,
      solved,
      interactionLocked,
      selectedSquare,
      attemptMove,
      selectOwnPiece,
      wrongSquare,
    ],
  );

  const squareStyles = useMemo(
    () =>
      buildSquareStyles({
        selectedSquare,
        lastMove,
        wrongSquare,
        legalDestinations,
      }),
    [selectedSquare, lastMove, wrongSquare, legalDestinations],
  );

  const enterSolveMode = () => {
    if (!puzzle) return;
    applyPuzzleBoard(puzzle);
  };

  const enterSolutionMode = () => {
    setMode('solution');
    setSolutionPaused(false);
    setFeedback('');
    setSolutionStep(0);
    setSolutionReplayKey((key) => key + 1);
    setSelectedSquare(null);
    setLegalDestinations([]);
    setWrongSquare(null);
    setSolved(false);
  };

  return (
    <CoachPage title="Solve Puzzle" subtitle="Preview and practice this puzzle.">
      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator color={Brand.gold} />
          <Text style={styles.muted}>Loading puzzle…</Text>
        </View>
      ) : error ? (
        <CoachCard style={styles.card}>
          <Text style={styles.error}>{error}</Text>
          <PrimaryButton
            label="Retry"
            onPress={() => {
              setLoading(true);
              void fetchPuzzle();
            }}
          />
        </CoachCard>
      ) : puzzle && game ? (
        <>
          <PuzzleChessboard
            fen={fen}
            boardOrientation={boardOrientation}
            allowInteraction={mode === 'solve' && !solved && !interactionLocked}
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
                Find the best move for {sideToMoveLabel}!
              </Text>
              <Text style={styles.instructionBody}>
                Tap a piece, then tap where it should go.
              </Text>
              {feedback && mode === 'solve' ? (
                <Text
                  style={[
                    styles.feedback,
                    solved ? styles.feedbackOk : styles.feedbackBad,
                  ]}>
                  {feedback}
                </Text>
              ) : null}
            </View>
          </View>

          <CoachCard style={styles.detailsCard}>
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
          </CoachCard>

          <CoachCard style={styles.controlsCard}>
            <View style={styles.modeToggle}>
              <Pressable
                onPress={enterSolveMode}
                style={[styles.modeBtn, mode === 'solve' ? styles.modeBtnActive : null]}
                accessibilityRole="button"
                accessibilityState={{ selected: mode === 'solve' }}>
                <Text style={[styles.modeText, mode === 'solve' ? styles.modeTextActive : null]}>
                  Solve
                </Text>
              </Pressable>
              <Pressable
                onPress={enterSolutionMode}
                style={[styles.modeBtn, mode === 'solution' ? styles.modeBtnActive : null]}
                accessibilityRole="button"
                accessibilityState={{ selected: mode === 'solution' }}>
                <Text
                  style={[styles.modeText, mode === 'solution' ? styles.modeTextActive : null]}>
                  Show Solution
                </Text>
              </Pressable>
            </View>

            {mode === 'solution' ? (
              <>
                <View style={styles.solutionActions}>
                  <Pressable
                    onPress={() => setSolutionPaused((paused) => !paused)}
                    style={styles.secondaryBtn}
                    accessibilityRole="button">
                    <SymbolView
                      name={{
                        ios: solutionPaused ? 'play.fill' : 'pause.fill',
                        android: solutionPaused ? 'play_arrow' : 'pause',
                        web: solutionPaused ? 'play_arrow' : 'pause',
                      }}
                      size={14}
                      tintColor={Brand.navy}
                    />
                    <Text style={styles.secondaryText}>
                      {solutionPaused ? 'Resume' : 'Pause'}
                    </Text>
                  </Pressable>
                  <Pressable
                    onPress={() => {
                      setSolutionPaused(false);
                      setSolutionStep(0);
                      setFeedback('');
                      setSolutionReplayKey((key) => key + 1);
                    }}
                    style={styles.secondaryBtn}
                    accessibilityRole="button">
                    <SymbolView
                      name={{
                        ios: 'arrow.counterclockwise',
                        android: 'refresh',
                        web: 'refresh',
                      }}
                      size={14}
                      tintColor={Brand.navy}
                    />
                    <Text style={styles.secondaryText}>Restart</Text>
                  </Pressable>
                </View>

                {solutionSteps.length > 0 ? (
                  <View style={styles.stepsBlock}>
                    <Text style={styles.stepsTitle}>Solution Steps</Text>
                    <View style={styles.stepsList}>
                      {solutionSteps.map((step, idx) => {
                        const isActive = solutionStep === idx + 1;
                        const isPast = solutionStep > idx + 1;
                        const isPlayerMove = !step.isSetup && step.color === playerColor;
                        return (
                          <View
                            key={step.stepNumber}
                            style={[
                              styles.stepRow,
                              isActive ? styles.stepRowActive : null,
                              isPast && !isActive ? styles.stepRowPast : null,
                            ]}>
                            <View style={styles.stepBadge}>
                              <Text style={styles.stepBadgeText}>{step.stepNumber}</Text>
                            </View>
                            <Text style={styles.stepCopy}>
                              <Text style={styles.stepColor}>{step.colorLabel}</Text>
                              {' plays '}
                              <Text
                                style={[
                                  styles.stepSan,
                                  isPlayerMove ? styles.stepSanPlayer : null,
                                ]}>
                                {step.san}
                              </Text>
                              {step.isSetup ? (
                                <Text style={styles.stepMeta}> (setup)</Text>
                              ) : null}
                              {isPlayerMove && !step.isSetup ? (
                                <Text style={styles.stepYou}> (you)</Text>
                              ) : null}
                            </Text>
                          </View>
                        );
                      })}
                    </View>
                    {solutionStep > 0 && solutionStep <= solutionSteps.length ? (
                      <Text style={styles.stepProgress}>
                        Playing step {solutionStep} of {solutionSteps.length}
                      </Text>
                    ) : null}
                  </View>
                ) : null}
              </>
            ) : null}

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
          </CoachCard>
        </>
      ) : null}
    </CoachPage>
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
  detailsCard: {
    gap: 12,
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
  controlsCard: {
    gap: 12,
  },
  modeToggle: {
    flexDirection: 'row',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Brand.border,
    backgroundColor: Brand.page,
    padding: 4,
    gap: 4,
  },
  modeBtn: {
    flex: 1,
    minHeight: 44,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modeBtnActive: {
    backgroundColor: Brand.white,
    borderWidth: 1,
    borderColor: Brand.border,
  },
  modeText: {
    color: Brand.subtitle,
    fontSize: 14,
    fontWeight: '700',
  },
  modeTextActive: {
    color: Brand.navy,
    fontWeight: '800',
  },
  solutionActions: {
    flexDirection: 'row',
    gap: 8,
  },
  secondaryBtn: {
    flex: 1,
    minHeight: 42,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Brand.border,
    backgroundColor: Brand.white,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  secondaryText: {
    color: Brand.navy,
    fontWeight: '700',
    fontSize: 13,
  },
  stepsBlock: {
    gap: 8,
  },
  stepsTitle: {
    color: Brand.label,
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.4,
    textTransform: 'uppercase',
  },
  stepsList: {
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Brand.border,
    backgroundColor: Brand.page,
    padding: 8,
    gap: 4,
    maxHeight: 220,
  },
  stepRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 7,
  },
  stepRowActive: {
    backgroundColor: '#FFF8E7',
    borderWidth: 1,
    borderColor: Brand.gold,
  },
  stepRowPast: {
    opacity: 0.6,
  },
  stepBadge: {
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: Brand.white,
    borderWidth: 1,
    borderColor: Brand.border,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 1,
  },
  stepBadgeText: {
    color: Brand.navy,
    fontSize: 10,
    fontWeight: '800',
  },
  stepCopy: {
    flex: 1,
    color: Brand.subtitle,
    fontSize: 13,
    lineHeight: 18,
  },
  stepColor: {
    color: Brand.navy,
    fontWeight: '700',
  },
  stepSan: {
    color: Brand.navy,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  stepSanPlayer: {
    color: Brand.gold,
  },
  stepMeta: {
    color: Brand.muted,
    fontSize: 11,
  },
  stepYou: {
    color: Brand.gold,
    fontSize: 11,
    fontWeight: '700',
  },
  stepProgress: {
    color: Brand.muted,
    fontSize: 12,
    textAlign: 'center',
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
});
