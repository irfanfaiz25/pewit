/** From this ratio of height to width on a picture is tall, as on the card (`TALL` in `domain/findings/card.rs`, D-203). */
const TALL = 1.2;

/** Whether a picture needs height more than width to be read, as one of a phone. */
export const isTall = ({ width, height }: { width: number; height: number }): boolean =>
  height >= width * TALL;
