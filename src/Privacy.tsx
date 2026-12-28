import { useState } from 'react';
import { Card, ToolHeader } from './components/ui';
import { clearStorage } from './storage';

export default function Privacy() {
  const [cleared, setCleared] = useState(false);
  return (
    <>
      <ToolHeader title="Privacy and stored data">This site sets no cookies, has no analytics and loads nothing from other companies. All calculations happen in your browser.</ToolHeader>
      <Card title="What your browser keeps">
        <p>These stay on your device and are never sent anywhere. They exist only to provide what you use:</p>
        <ul className="look-for">
          <li>
            <strong>Favorites</strong>, saved when you star a tool.
          </li>
          <li>
            <strong>Host, port and interface names</strong> you fill in for the command pages, so the pages share them.
          </li>
          <li>
            <strong>Your change plan draft</strong>, until you close the tab.
          </li>
          <li>
            <strong>A copy of the site itself</strong>, so it also opens without a connection.
          </li>
        </ul>
        <div className="actions">
          <button
            type="button"
            onClick={() => {
              clearStorage();
              setCleared(true);
            }}
          >
            Delete favorites, inputs and draft
          </button>
          {cleared && <span role="status">Deleted.</span>}
        </div>
      </Card>
      <Card title="Links">
        <p>
          Most tools keep their inputs in the part of the address after <code>#</code>, so you can bookmark or share a calculation. Browsers do not send that part to the server, but anyone who gets the link
          can read it. Tools for configurations, change plans, keys and certificates never put your input in the address.
        </p>
      </Card>
      <Card title="Hosting">
        <p>
          The files come from GitHub Pages. Like any web host, GitHub sees your IP address when the page loads. See the{' '}
          <a href="https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement" rel="noreferrer">
            GitHub privacy statement
          </a>
          .
        </p>
      </Card>
    </>
  );
}
