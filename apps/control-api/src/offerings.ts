import { ServiceUnavailableException } from '@nestjs/common';

export const offeringsEntry = { slug: 'offerings', title: 'AI-driven enterprise solutions' };

function clientContacts(value?: string): { label: string; text: string; icon: string }[] {
  if (!value) return [];
  try {
    const contacts: unknown = JSON.parse(value);
    if (!contacts || Array.isArray(contacts) || typeof contacts !== 'object') throw new Error();
    return Object.entries(contacts).map(([label, text]) => {
      if (!label.trim() || typeof text !== 'string' || !text.trim()) throw new Error();
      return { label, text, icon: 'business' };
    });
  } catch {
    throw new ServiceUnavailableException('The local offerings client directory is invalid.');
  }
}

function localResearchSection(value: string) {
  try {
    const { heading, body, bullets, sources } = JSON.parse(value);
    const hasText = (text: unknown): text is string => typeof text === 'string' && text.trim().length > 0;
    if (!hasText(heading) || !hasText(body) || !Array.isArray(bullets) || !bullets.every(hasText) ||
        !Array.isArray(sources)) throw new Error();
    const links = sources.map(({ label, url }) => {
      if (!hasText(label) || !hasText(url) || new URL(url).protocol !== 'https:') throw new Error();
      return { label, url };
    });
    return { id: 'restrictions', icon: 'description', heading, body, bullets, sources: links };
  } catch {
    throw new ServiceUnavailableException('The local offerings research section is invalid.');
  }
}

export function offeringsArticle(localContacts?: string, localResearch?: string) {
  const clients = clientContacts(localContacts);
  return {
    article: {
      title: offeringsEntry.title,
      titleHidden: true,
      subtitle: 'We help enterprise finance and data teams put AI-driven solutions into production, on the platforms they already run.',
      sections: [
        {
          id: 'offerings', heading: 'Services', headingHidden: true, icon: 'work_outline', layout: 'columns',
          entries: [
            {
              label: 'Oracle',
              icon: 'account_balance',
              text: 'We help finance teams implement Oracle and improve month-end close and reporting.',
              differentiators: [
                'Trace close and reporting issues to their cause in the live system.',
                'Release fixes in stages so finance can check each change.',
              ],
            },
            {
              label: 'Data platforms',
              icon: 'storage',
              text: 'We set up Databricks or Snowflake, build finance data pipelines and turn ledger data into reporting dashboards.',
              differentiators: [
                'Bring ledger and operational data into one reporting model.',
                'Reconcile dashboard totals to the source ledger.',
              ],
            },
            {
              label: 'AI platforms',
              icon: 'hub',
              text: 'We build the web applications and server infrastructure that teams need to run AI workflows.',
              differentiators: [
                'Route each request through a defined workflow in the Limestreet engine.',
                'Limit each workflow to its approved tools and data.',
              ],
            },
            {
              label: 'Strategy and advisory',
              icon: 'architecture',
              text: 'We compare investment options, build the business case and define the target architecture.',
              differentiators: [
                'Link the proposed architecture to the investment case.',
                'Map dependencies so teams know which work to start first.',
              ],
            },
          ],
        },
        {
          id: 'applications', heading: 'Applications', icon: 'apps', layout: 'logos',
          body: 'Platforms and applications our teams work with on finance and data projects.',
          entries: [
            { label: 'Oracle', logo: 'oracle' },
            { label: 'Databricks', logo: 'databricks' },
            { label: 'Snowflake', logo: 'snowflake' },
            { label: 'Microsoft Azure', logo: 'azure' },
            { label: 'AWS', logo: 'aws' },
            { label: 'Google Cloud', logo: 'google-cloud' },
            { label: 'GitHub', logo: 'github' },
            { label: 'Jira', logo: 'jira' },
            { label: 'Confluence', logo: 'confluence' },
            { label: 'SharePoint', logo: 'sharepoint' },
            { label: 'ServiceNow', logo: 'servicenow' },
            { label: 'VS Code', logo: 'vscode' },
          ],
        },
        {
          id: 'clients', heading: 'Clients', icon: 'business', layout: 'columns',
          columns: Math.min(clients.length, 5) || undefined,
          body: 'Organisations we have worked with, and the people who lead those relationships.',
          entries: clients,
        },
        {
          id: 'team', heading: 'Team', icon: 'groups', layout: 'columns',
          body: 'Our core team of five to six people draws on a wider network when a project needs additional expertise.',
          entries: [
            { label: 'Tarun', icon: 'person_outline', text: 'Works with clients and the Oracle and data specialists across finance and technology engagements.' },
            { label: 'Oracle specialists', icon: 'account_balance', text: 'Trace issues in Oracle finance and deliver improvements to close and reporting.' },
            { label: 'Data specialists', icon: 'storage', text: 'Build finance data pipelines, reconcile ledger figures and develop reporting dashboards.' },
            { label: 'Specialist network', icon: 'hub', text: 'Brings in additional expertise for work outside the core team’s specialisms.' },
          ],
        },
        {
          id: 'alliances', heading: 'Alliances', icon: 'handshake', layout: 'columns', columns: 3,
          body: 'Three technology platforms offer opportunities for collaboration on finance and data projects.',
          entries: [
            { label: 'Oracle', icon: 'account_balance', text: 'Finance transformation, with a focus on resolving issues in close and reporting.' },
            { label: 'Databricks', icon: 'account_tree', text: 'Data pipelines that bring ledger and operational records together for finance teams.' },
            { label: 'Snowflake', icon: 'storage', text: 'Finance reporting models that let teams trace dashboard figures back to the ledger.' },
          ],
        },
        ...(localResearch ? [localResearchSection(localResearch)] : []),
      ],
    },
  };
}
