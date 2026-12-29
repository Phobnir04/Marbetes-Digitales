import type { Transition } from 'motion/react';

/**
 * Centralized motion tokens inspired by transitions.dev principles:
 * compositor-only transforms/opacity/filter, snappy exit, smooth spring settle,
 * and automatic reduced-motion compliance via <MotionConfig reducedMotion="user">.
 */
export const MOTION_EASE = {
  outExpo: [0.16, 1, 0.3, 1] as const,
  snappy: [0.2, 0, 0, 1] as const,
};

export const MOTION_DURATION = {
  fast: 0.14,
  base: 0.2,
  slow: 0.28,
};

export const SPRING_TAB: Transition = {
  type: 'spring',
  stiffness: 460,
  damping: 36,
  mass: 0.7,
};

export const SPRING_POP: Transition = {
  type: 'spring',
  stiffness: 420,
  damping: 28,
  mass: 0.75,
};

export const VIEW_TRANSITION = {
  initial: { opacity: 0, y: 10, filter: 'blur(4px)' },
  animate: {
    opacity: 1,
    y: 0,
    filter: 'blur(0px)',
    transition: { duration: 0.22, ease: MOTION_EASE.outExpo },
  },
  exit: {
    opacity: 0,
    y: -6,
    filter: 'blur(2px)',
    transition: { duration: 0.13, ease: MOTION_EASE.snappy },
  },
};

export const POPOVER_TRANSITION = {
  initial: { opacity: 0, scale: 0.94, y: -4, filter: 'blur(3px)' },
  animate: {
    opacity: 1,
    scale: 1,
    y: 0,
    filter: 'blur(0px)',
    transition: { duration: 0.18, ease: MOTION_EASE.outExpo },
  },
  exit: {
    opacity: 0,
    scale: 0.96,
    y: -3,
    filter: 'blur(2px)',
    transition: { duration: 0.12, ease: MOTION_EASE.snappy },
  },
};

export const MODAL_PANEL_TRANSITION = {
  initial: { opacity: 0, scale: 0.94, y: 10, filter: 'blur(4px)' },
  animate: {
    opacity: 1,
    scale: 1,
    y: 0,
    filter: 'blur(0px)',
    transition: { duration: 0.22, ease: MOTION_EASE.outExpo },
  },
  exit: {
    opacity: 0,
    scale: 0.96,
    y: 8,
    filter: 'blur(2px)',
    transition: { duration: 0.14, ease: MOTION_EASE.snappy },
  },
};

export const NUMBER_SWAP_TRANSITION = {
  initial: { opacity: 0, y: 8, scale: 0.96, filter: 'blur(4px)' },
  animate: {
    opacity: 1,
    y: 0,
    scale: 1,
    filter: 'blur(0px)',
    transition: { duration: 0.22, ease: MOTION_EASE.outExpo },
  },
  exit: {
    opacity: 0,
    y: -8,
    scale: 0.96,
    filter: 'blur(3px)',
    transition: { duration: 0.14, ease: MOTION_EASE.snappy },
  },
};
