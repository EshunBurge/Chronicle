import { useState } from "react";
import { useNavigate } from "react-router-dom";
import LogDialog from "../components/LogDialog";
import { Button, Check, Chip } from "../components/ui";
import { TYPE_LABEL } from "../lib/format";
import { useUI } from "../lib/store";
import { MEDIA_TYPES, type MediaType } from "../lib/types";
import { saveProfile } from "./Profile";

const GENRES = ["fantasy", "science fiction", "mystery", "romance", "history", "biography", "poetry", "drama", "comedy", "horror", "documentary", "adventure", "jazz", "rock", "hip-hop", "classical"];

export default function Onboarding() {
  const navigate = useNavigate();
  const { openLog, log, say } = useUI();
  const [step, setStep] = useState(0);
  const [types, setTypes] = useState<MediaType[]>([]);
  const [genres, setGenres] = useState<string[]>([]);
  const [isPublic, setPublic] = useState(false);
  const toggle = <T,>(list: T[], v: T) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

  async function finish(then?: () => void) {
    // Put the answer straight into the cache, so Home does not see the old "not onboarded" copy.
    try {
      await saveProfile({ favorite_categories: types, favorite_genres: genres, is_public: isPublic, onboarded: true });
    } catch (e) {
      say((e as Error).message);
      return;
    }
    navigate("/");
    then?.();
  }

  return (
    <main className="mx-auto flex min-h-dvh max-w-xl flex-col justify-center gap-6 p-6">
      <p className="text-sm text-muted">Step {step + 1} of 4</p>
      {step === 0 && <><h1>What do you keep track of?</h1><div className="flex flex-wrap gap-2">{MEDIA_TYPES.map((t) => <Chip key={t} active={types.includes(t)} onClick={() => setTypes(toggle(types, t))}>{TYPE_LABEL[t]}</Chip>)}</div></>}
      {step === 1 && <><h1>What do you lean toward?</h1><p className="text-muted">These shape suggestions in Discover.</p><div className="flex flex-wrap gap-2">{GENRES.map((g) => <Chip key={g} active={genres.includes(g)} onClick={() => setGenres(toggle(genres, g))}>{g}</Chip>)}</div></>}
      {step === 2 && <><h1>Your privacy</h1><p className="text-muted">Everything is private. A public profile only ever shows the collections and reviews you mark public. Reflections and your journal are never public.</p>
        <Check label="Allow a public profile page" checked={isPublic} onChange={(e) => setPublic(e.target.checked)} /></>}
      {step === 3 && <><h1>Log your first experience</h1><p className="text-muted">Something you finished recently, or something you are in the middle of.</p>
        <Button variant="primary" onClick={() => openLog()}>Log something</Button></>}
      <div className="flex justify-between border-t border-rule pt-4">
        <Button variant="ghost" onClick={() => finish()}>Skip setup</Button>
        <div className="flex gap-2">
          {step > 0 && <Button onClick={() => setStep(step - 1)}>Back</Button>}
          <Button variant={step < 3 ? "primary" : "outline"} onClick={() => (step < 3 ? setStep(step + 1) : finish())}>{step < 3 ? "Continue" : "Go to my Chronicle"}</Button>
        </div>
      </div>
      {log && <LogDialog />}
    </main>
  );
}
