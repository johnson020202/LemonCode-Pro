import type { GitCommitReview } from "@lcode/shared";
export function selectCommitReviewGroup(review: GitCommitReview | null, position: number) {
    return review?.groups[position] ?? null;
}
export function advanceCommitReviewPosition(review: GitCommitReview | null, position: number, committed: { id: string; groupId: string; }) {
    return review?.id === committed.id && review.groups[position]?.id === committed.groupId
        ? position + 1
        : position;
}
export function canSubmitCommitReview(review: GitCommitReview | null, position: number, acknowledged: boolean) {
    if (!review)
        return true;
    const group = selectCommitReviewGroup(review, position);
    return Boolean(group && (!group.requiresConfirmation || acknowledged));
}
