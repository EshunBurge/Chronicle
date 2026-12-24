import type { MediaType } from "./types";

const PROMPTS: Record<MediaType, string[]> = {
  book: ["What did this book make you think about?", "Was there a character you connected with?",
    "What idea will stay with you?", "Did your interpretation change as you read?"],
  movie: ["What scene stayed with you?", "How did the film make you feel?", "What did you think of the ending?",
    "What would you remember about this film in five years?"],
  tv: ["Which character developed the most?", "Did the story keep your interest?", "What was your favorite episode?",
    "How did the finale change your interpretation?"],
  album: ["What atmosphere does this album create?", "Which track stood out?",
    "What memories does this music bring back?", "When would you listen to it again?"],
  podcast: ["What did you learn that you want to keep?", "Where did you disagree?", "Who would you send this to?"],
  game: ["What did you enjoy about the experience?", "How did the gameplay affect the story?",
    "What moment was most memorable?"],
  documentary: ["What did you not know before?", "What did it leave out?", "Did it change your mind about anything?"],
  custom: ["What stayed with you?", "Who were you with?", "What would you want to remember?"],
};
export const promptsFor = (type: MediaType) => PROMPTS[type];
