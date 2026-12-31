import { NotesEditor } from "@/components/notes-editor";

export default async function DocPage(props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  return <NotesEditor docId={id} />;
}
