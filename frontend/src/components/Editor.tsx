import { EditorContent, useEditor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { Bold, Heading2, Italic, List, ListOrdered, Quote } from "lucide-react";
import { useEffect, useState } from "react";
import { textToHtml } from "../lib/format";
import { Button, Textarea } from "./ui";

/** Rich text with a plain-text mode. Always reports HTML; the server sanitizes it. */
export function Editor({ value, onChange, label }: { value: string; onChange(html: string): void; label: string }) {
  const [plain, setPlain] = useState<string | null>(null);
  const editor = useEditor({
    extensions: [StarterKit.configure({ link: { openOnClick: false } })],
    content: value,
    editorProps: { attributes: { class: "prose-journal", role: "textbox", "aria-multiline": "true", "aria-label": label } },
    onUpdate: ({ editor }) => onChange(editor.isEmpty ? "" : editor.getHTML()),
  });
  useEffect(() => {
    if (editor && value !== editor.getHTML() && !(value === "" && editor.isEmpty) && plain === null) {
      editor.commands.setContent(value, { emitUpdate: false });
    }
  }, [editor, value, plain]);
  if (!editor) return null;

  const tool = (name: string, Icon: typeof Bold, run: () => void, active: boolean) => (
    <Button variant="ghost" size="sm" aria-label={name} aria-pressed={active} className={active ? "bg-rule/60" : ""} onClick={run}><Icon size={16} /></Button>
  );
  const chain = () => editor.chain().focus();
  return (
    <div className="rounded-md border border-rule bg-sheet">
      <div className="flex flex-wrap items-center gap-1 border-b border-rule p-1">
        {plain === null && <>
          {tool("Bold", Bold, () => chain().toggleBold().run(), editor.isActive("bold"))}
          {tool("Italic", Italic, () => chain().toggleItalic().run(), editor.isActive("italic"))}
          {tool("Heading", Heading2, () => chain().toggleHeading({ level: 2 }).run(), editor.isActive("heading"))}
          {tool("Bulleted list", List, () => chain().toggleBulletList().run(), editor.isActive("bulletList"))}
          {tool("Numbered list", ListOrdered, () => chain().toggleOrderedList().run(), editor.isActive("orderedList"))}
          {tool("Quotation", Quote, () => chain().toggleBlockquote().run(), editor.isActive("blockquote"))}
        </>}
        <Button variant="ghost" size="sm" className="ml-auto" onClick={() => {
          if (plain === null) setPlain(editor.getText({ blockSeparator: "\n" }));
          else setPlain(null);
        }}>{plain === null ? "Plain text" : "Formatted text"}</Button>
      </div>
      {plain === null ? <EditorContent editor={editor} className="p-4" /> : (
        <Textarea aria-label={label} className="prose-journal min-h-52 max-w-none border-0" value={plain}
          onChange={(e) => { setPlain(e.target.value); onChange(e.target.value ? textToHtml(e.target.value) : ""); }} />
      )}
    </div>
  );
}
