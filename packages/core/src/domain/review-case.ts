export const REVIEW_IMAGE_KINDS = ["diagram", "screenshot"] as const;

export type ReviewImageKind = (typeof REVIEW_IMAGE_KINDS)[number];

export interface ReviewImage {
  readonly mimeType: string;
  readonly base64: string;
  readonly kind: ReviewImageKind;
}

export interface ReviewCase {
  readonly id: string;
  readonly repositoryPath: string;
  readonly diff: string;
  readonly images: readonly ReviewImage[];
}
