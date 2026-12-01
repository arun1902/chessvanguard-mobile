import type { PuzzleQueueItem } from '@/features/puzzles/types';

type PlayQueueState = {
  batchId?: string;
  items: PuzzleQueueItem[];
  index: number;
};

let queueState: PlayQueueState = { items: [], index: -1 };

export function setPlayQueue(items: PuzzleQueueItem[], index: number, batchId?: string) {
  queueState = { items, index, batchId };
}

export function getPlayQueue() {
  return queueState;
}

export function getNextUnsolvedQueueItem(): {
  item: PuzzleQueueItem;
  index: number;
  batchId?: string;
} | null {
  const { items, index, batchId } = queueState;
  if (!items.length || index < 0) return null;
  const nextIndex = items.findIndex((item, i) => i > index && !item.isSolved);
  if (nextIndex < 0) return null;
  return { item: items[nextIndex], index: nextIndex, batchId };
}

export function markQueueItemSolved(puzzleId: string) {
  queueState = {
    ...queueState,
    items: queueState.items.map((item) =>
      item.puzzleId === puzzleId ? { ...item, isSolved: true } : item
    ),
  };
}
