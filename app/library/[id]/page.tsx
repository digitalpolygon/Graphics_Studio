import Studio from "@/components/Studio";

export default async function TemplatePage({ params }: PageProps<"/library/[id]">) {
  const { id } = await params;
  return <Studio id={id} />;
}
