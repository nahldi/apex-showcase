import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';

type MotionEnvironmentSnapshot = {
  hidden: boolean;
  unfocused: boolean;
  reduced: boolean;
};

const SERVER_SNAPSHOT: MotionEnvironmentSnapshot = { hidden: true, unfocused: true, reduced: true };
let snapshot: MotionEnvironmentSnapshot = SERVER_SNAPSHOT;
let listening = false;
const listeners = new Set<() => void>();
const visibilitySubscribers = new WeakMap<Element, Set<(offscreen: boolean) => void>>();
let sharedIntersectionObserver: IntersectionObserver | null = null;

function readBrowserSnapshot(): MotionEnvironmentSnapshot {
  return {
    hidden: document.hidden,
    unfocused: !document.hasFocus(),
    reduced: !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches,
  };
}

function publishEnvironment() {
  const next = readBrowserSnapshot();
  if (next.hidden === snapshot.hidden && next.unfocused === snapshot.unfocused && next.reduced === snapshot.reduced) return;
  snapshot = next;
  listeners.forEach((listener) => listener());
}

function ensureEnvironmentListeners() {
  if (listening || typeof window === 'undefined' || typeof document === 'undefined') return;
  listening = true;
  snapshot = readBrowserSnapshot();
  document.addEventListener('visibilitychange', publishEnvironment);
  window.addEventListener('focus', publishEnvironment);
  window.addEventListener('blur', publishEnvironment);
  window.matchMedia?.('(prefers-reduced-motion: reduce)').addEventListener?.('change', publishEnvironment);
}

function subscribeEnvironment(listener: () => void) {
  ensureEnvironmentListeners();
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function getEnvironmentSnapshot() {
  ensureEnvironmentListeners();
  return snapshot;
}

function getSharedIntersectionObserver() {
  if (sharedIntersectionObserver || typeof IntersectionObserver === 'undefined') return sharedIntersectionObserver;
  sharedIntersectionObserver = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      visibilitySubscribers.get(entry.target)?.forEach((listener) => listener(!entry.isIntersecting));
    }
  }, { threshold: 0.01 });
  return sharedIntersectionObserver;
}

function observeVisibility(node: Element, listener: (offscreen: boolean) => void) {
  let nodeListeners = visibilitySubscribers.get(node);
  if (!nodeListeners) {
    nodeListeners = new Set();
    visibilitySubscribers.set(node, nodeListeners);
    getSharedIntersectionObserver()?.observe(node);
  }
  nodeListeners.add(listener);
  return () => {
    const current = visibilitySubscribers.get(node);
    current?.delete(listener);
    if (!current?.size) {
      getSharedIntersectionObserver()?.unobserve(node);
      visibilitySubscribers.delete(node);
    }
  };
}

export function useMotionEnvironment<T extends HTMLElement>({ observe = true }: { observe?: boolean } = {}) {
  const environment = useSyncExternalStore(subscribeEnvironment, getEnvironmentSnapshot, () => SERVER_SNAPSHOT);
  const [offscreen, setOffscreen] = useState(false);
  const nodeRef = useRef<T | null>(null);
  const stopObservingRef = useRef<(() => void) | null>(null);

  const ref = useCallback((node: T | null) => {
    stopObservingRef.current?.();
    stopObservingRef.current = null;
    nodeRef.current = node;
    if (!node) return;
    setOffscreen(false);
    if (!observe) return;
    stopObservingRef.current = observeVisibility(node, setOffscreen);
  }, [observe]);

  useEffect(() => () => {
    stopObservingRef.current?.();
    stopObservingRef.current = null;
    nodeRef.current = null;
  }, []);

  return {
    ref,
    ...environment,
    offscreen,
    paused: environment.hidden || environment.unfocused || offscreen,
  };
}
