import { Heart, Laugh, type LucideIcon, PartyPopper, ThumbsUp, Zap } from "lucide-react";
import type { Reaction } from "../../../shared/types";

/**
 * The only mapping from a reaction id to what is drawn (plan §2): fixed Lucide outline icons. Nothing
 * from a frame becomes markup, a class name or a URL; an id outside the enum never reaches here.
 */
const ICONS: Readonly<Record<Reaction, LucideIcon>> = {
  good: ThumbsUp,
  heart: Heart,
  laugh: Laugh,
  celebrate: PartyPopper,
  pop: Zap,
};

/** The reaction's outline icon: 24 px, stroke 1.8, `currentColor`, decorative. */
export function ReactionIcon({ reaction }: { reaction: Reaction }) {
  const Icon = ICONS[reaction];
  return <Icon size={24} strokeWidth={1.8} aria-hidden="true" focusable="false" />;
}
