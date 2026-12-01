import { useCallback, useMemo, useRef } from 'react';
import {
  Platform,
  StyleSheet,
  useWindowDimensions,
  View,
  type GestureResponderEvent,
} from 'react-native';
import { Chessboard } from 'react-native-chessboardjs';

type BoardOrientation = 'white' | 'black';

type PuzzleChessboardProps = {
  fen: string;
  boardOrientation: BoardOrientation;
  allowInteraction: boolean;
  squareStyles?: Record<string, object>;
  onSquarePress: (square: string) => void;
  /** Used on web for drag-and-drop. Ignored on native (tap-to-move only). */
  onPieceDrop?: (from: string, to: string) => boolean;
};

const SELECT_HIGHLIGHT = 'rgba(20, 85, 30, 0.5)';
const LAST_MOVE_HIGHLIGHT = 'rgba(205, 210, 106, 0.8)';
const WRONG_HIGHLIGHT = 'rgba(220, 38, 38, 0.55)';
const TAP_SLOP_PX = 12;

const FILES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'] as const;
const IS_WEB = Platform.OS === 'web';

function squareAt(row: number, col: number, orientation: BoardOrientation): string {
  return orientation === 'white'
    ? `${FILES[col]}${8 - row}`
    : `${FILES[7 - col]}${row + 1}`;
}

function hitSquare(
  x: number,
  y: number,
  boardWidth: number,
  orientation: BoardOrientation
): string | null {
  if (boardWidth <= 0) return null;
  if (x < 0 || y < 0 || x >= boardWidth || y >= boardWidth) return null;
  const squareSize = boardWidth / 8;
  const col = Math.floor(x / squareSize);
  const row = Math.floor(y / squareSize);
  if (col < 0 || col > 7 || row < 0 || row > 7) return null;
  return squareAt(row, col, orientation);
}

export function buildSquareStyles(opts: {
  selectedSquare?: string | null;
  lastMove?: { from: string; to: string } | null;
  wrongSquare?: string | null;
  legalDestinations?: string[];
}): Record<string, object> {
  const styles: Record<string, object> = {};
  if (opts.lastMove) {
    styles[opts.lastMove.from] = { backgroundColor: LAST_MOVE_HIGHLIGHT };
    styles[opts.lastMove.to] = { backgroundColor: LAST_MOVE_HIGHLIGHT };
  }
  if (opts.selectedSquare) {
    styles[opts.selectedSquare] = { backgroundColor: SELECT_HIGHLIGHT };
  }
  for (const square of opts.legalDestinations ?? []) {
    styles[square] = {
      ...(styles[square] ?? {}),
      borderWidth: 3,
      borderColor: 'rgba(20,85,30,0.45)',
    };
  }
  if (opts.wrongSquare) {
    styles[opts.wrongSquare] = { backgroundColor: WRONG_HIGHLIGHT };
  }
  return styles;
}

/**
 * Native: one transparent responder layer maps tap coordinates → squares.
 * Empty per-square Pressables collapse on Android and ScrollView steals gestures;
 * claiming the responder here keeps two-tap moves reliable inside StudentPage.
 *
 * Web: library drag + click handlers (no overlay).
 */
export function PuzzleChessboard({
  fen,
  boardOrientation,
  allowInteraction,
  squareStyles,
  onSquarePress,
  onPieceDrop,
}: PuzzleChessboardProps) {
  const { width } = useWindowDimensions();
  const boardWidth = useMemo(() => Math.min(width - 32, 420), [width]);
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);

  const emitSquare = useCallback(
    (x: number, y: number) => {
      if (!allowInteraction) return;
      const square = hitSquare(x, y, boardWidth, boardOrientation);
      if (square) onSquarePress(square);
    },
    [allowInteraction, boardWidth, boardOrientation, onSquarePress]
  );

  const onGrant = useCallback(
    (event: GestureResponderEvent) => {
      if (!allowInteraction) return;
      const { locationX, locationY } = event.nativeEvent;
      touchStartRef.current = { x: locationX, y: locationY };
    },
    [allowInteraction]
  );

  const onRelease = useCallback(
    (event: GestureResponderEvent) => {
      const start = touchStartRef.current;
      touchStartRef.current = null;
      if (!allowInteraction || !start) return;

      const { locationX, locationY } = event.nativeEvent;
      const dx = Math.abs(locationX - start.x);
      const dy = Math.abs(locationY - start.y);
      // Ignore finger slides so a scroll attempt on the board does not fire a move.
      if (dx > TAP_SLOP_PX || dy > TAP_SLOP_PX) return;
      emitSquare(start.x, start.y);
    },
    [allowInteraction, emitSquare]
  );

  if (IS_WEB) {
    return (
      <View style={[styles.wrap, { width: boardWidth }]}>
        <Chessboard
          options={{
            id: 'puzzle-board',
            position: fen,
            boardOrientation,
            boardWidth,
            allowDragging: allowInteraction,
            allowDrawingArrows: false,
            showAnimations: true,
            squareStyles: squareStyles ?? {},
            onPieceDrop: ({ sourceSquare, targetSquare }) => {
              if (!allowInteraction || !targetSquare || !onPieceDrop) return false;
              return onPieceDrop(sourceSquare, targetSquare);
            },
            onSquareClick: ({ square }) => {
              if (!allowInteraction || !square) return;
              onSquarePress(square);
            },
          }}
        />
      </View>
    );
  }

  return (
    <View
      collapsable={false}
      style={[styles.wrap, { width: boardWidth, height: boardWidth }]}
      // Claim the touch so the parent ScrollView cannot cancel a tap mid-gesture.
      onStartShouldSetResponder={() => allowInteraction}
      onMoveShouldSetResponder={() => false}
      onResponderTerminationRequest={() => false}
      onResponderGrant={onGrant}
      onResponderRelease={onRelease}
      onResponderTerminate={() => {
        touchStartRef.current = null;
      }}>
      <View pointerEvents="none" collapsable={false} style={styles.boardLayer}>
        <Chessboard
          options={{
            id: 'puzzle-board',
            position: fen,
            boardOrientation,
            boardWidth,
            allowDragging: false,
            allowDrawingArrows: false,
            showAnimations: true,
            squareStyles: squareStyles ?? {},
          }}
        />
      </View>
      <View
        pointerEvents="none"
        collapsable={false}
        style={[StyleSheet.absoluteFill, styles.hitFill]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    alignSelf: 'center',
    borderRadius: 14,
    overflow: 'hidden',
    backgroundColor: 'transparent',
  },
  boardLayer: {
    width: '100%',
    height: '100%',
  },
  hitFill: {
    backgroundColor: 'transparent',
  },
});
