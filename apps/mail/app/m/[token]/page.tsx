import { ExternalReader } from "@/components/external-reader";

export default async function ExternalMailPage(props: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await props.params;
  return <ExternalReader token={token} />;
}
