import type { ProjectState, Review } from '../shared/protocol';

export interface News {
  reviews: Review[];
  /** A task of the selected spec was finished. */
  taskDone: boolean;
}

/** What happened between two reads of the same folder. */
export function findNews(before: ProjectState, now: ProjectState): News {
  const known = new Set(before.reviews.map((review) => review.id));
  const done = (state: ProjectState) => new Map(state.specs.map((spec) => [spec.name, spec.taskProgress?.completed ?? 0]));
  const earlier = done(before);
  return {
    reviews: now.reviews.filter((review) => !known.has(review.id)),
    taskDone: [...done(now)].some(([name, count]) => earlier.has(name) && count > earlier.get(name)!),
  };
}
