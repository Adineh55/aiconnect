# @tensorpass/aiconnect-react

The React components and hooks of AI Connect: the connect window, a chat with your site's tools, and the interface modules (side panel, popup, inline chat, search bar, full page). Each visitor answers with their own AI account through the AI Wallet browser extension, or signs in with OpenRouter or the TensorPass plan without it.

```bash
npm install @tensorpass/aiconnect @tensorpass/aiconnect-react
```

```tsx
import { AiConnectProvider, AiChatPanel } from '@tensorpass/aiconnect-react';
import '@tensorpass/aiconnect-react/styles.css';

<AiChatPanel mcp="/api/mcp" system="You answer questions about this site." credit />
```

`credit` draws the TensorPass mark and the line "AI features powered by TensorPass" under the question box, in the page's language, and leaves it out inside the TensorPass app's own browser (`client.walletHost` is `'app'`); a page in Chrome on Android that the app answers over the local connection (`'local'`) keeps it. `footer` adds your own line beside it.

It needs React 19 or later. Docs: https://tensorpass.app/docs. React quickstart: https://tensorpass.app/docs/quickstart/react. Next.js quickstart: https://tensorpass.app/docs/quickstart/nextjs.

Apache License 2.0. The names AI Connect, AI Wallet and TensorPass and the TensorPass mark are not licensed.
