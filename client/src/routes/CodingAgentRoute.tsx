import { CodingAgentView, createBackendCodingAgentClient } from '~/components/CodingAgent';

const client = createBackendCodingAgentClient();

export default function CodingAgentRoute() {
  return <CodingAgentView client={client} />;
}
