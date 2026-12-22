import Generator from "@/components/Generator";

// Blog post headers: same chat + canvas tools as /generate, but one blog size only and their own list of posts.
export default async function BlogPage({ searchParams }: PageProps<"/blog">) {
  const { d, edit, job } = await searchParams;
  return <Generator kind="blog" initialId={typeof d === "string" ? d : undefined} initialEdit={typeof edit === "string" ? edit : undefined} jobId={typeof job === "string" ? job : undefined} />;
}
