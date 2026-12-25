"use client";

import { useCallback, useState } from "react";

export interface CanvasHistoryState<T> {
  past: T[];
  present: T;
  future: T[];
}

export function createHistoryState<T>(initial: T): CanvasHistoryState<T> {
  return { past: [], present: initial, future: [] };
}

export function pushHistorySnapshot<T>(
  state: CanvasHistoryState<T>,
  next: T,
  maxDepth = 40
): CanvasHistoryState<T> {
  const past = [...state.past, state.present].slice(-maxDepth);
  return { past, present: next, future: [] };
}

export function undoHistorySnapshot<T>(state: CanvasHistoryState<T>): CanvasHistoryState<T> {
  if (state.past.length === 0) return state;
  const previous = state.past[state.past.length - 1];
  return {
    past: state.past.slice(0, -1),
    present: previous,
    future: [state.present, ...state.future],
  };
}

export function redoHistorySnapshot<T>(state: CanvasHistoryState<T>): CanvasHistoryState<T> {
  if (state.future.length === 0) return state;
  const [next, ...rest] = state.future;
  return {
    past: [...state.past, state.present],
    present: next,
    future: rest,
  };
}

export function useCanvasHistory<T>(initial: T, maxDepth = 40) {
  const [history, setHistory] = useState<CanvasHistoryState<T>>(() => createHistoryState(initial));

  const push = useCallback(
    (next: T) => {
      setHistory((prev) => pushHistorySnapshot(prev, next, maxDepth));
    },
    [maxDepth]
  );

  const undo = useCallback(() => {
    setHistory((prev) => undoHistorySnapshot(prev));
  }, []);

  const redo = useCallback(() => {
    setHistory((prev) => redoHistorySnapshot(prev));
  }, []);

  const reset = useCallback((value: T) => {
    setHistory(createHistoryState(value));
  }, []);

  return {
    present: history.present,
    canUndo: history.past.length > 0,
    canRedo: history.future.length > 0,
    push,
    undo,
    redo,
    reset,
  };
}
