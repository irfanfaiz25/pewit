import type { MusicStyle } from '@/lib/ipc/music';
import { auraLook } from './AuraLook';
import type { Look } from './scene';
import { stickerLook } from './StickerLook';
import { tapeLook } from './TapeLook';

/** Every look by its name. TypeScript asks for a row when Rust gets another style. */
export const LOOKS: Record<MusicStyle, Look> = {
  aura: auraLook,
  sticker: stickerLook,
  tape: tapeLook,
};
