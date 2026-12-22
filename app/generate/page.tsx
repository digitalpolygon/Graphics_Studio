import Generator from "@/components/Generator";

export default async function GeneratePage({ searchParams }: PageProps<"/generate">) {
  const { d, edit, job } = await searchParams;
  return <Generator initialId={typeof d === "string" ? d : undefined} initialEdit={typeof edit === "string" ? edit : undefined} jobId={typeof job === "string" ? job : undefined} />;
}
