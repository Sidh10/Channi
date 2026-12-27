import { useState } from 'react';
import { getOperatorToken, setOperatorToken } from '../api.js';

// Shown only when the API has DEMO_TOKEN set (decisions.md D32). Typed once per browser and kept in
// its localStorage. Not real authentication.
export default function OperatorToken({ log }) {
  const [saved, setSaved] = useState(() => Boolean(getOperatorToken()));
  const [value, setValue] = useState('');

  if (saved) {
    return (
      <div className="stack-tight">
        <span className="label">Operator token</span>
        <span>Saved in this browser · <button className="link" onClick={() => { setOperatorToken(''); setSaved(false); }}>change</button></span>
      </div>
    );
  }
  const save = (e) => {
    e.preventDefault();
    if (!value) return;
    setOperatorToken(value);
    setValue('');
    setSaved(true);
    log('Operator token saved in this browser.', 'ok');
  };
  return (
    <form className="stack-tight" onSubmit={save}>
      <label className="field">
        <span className="label">Operator token</span>
        <input type="password" autoComplete="off" value={value} onChange={(e) => setValue(e.target.value)} placeholder="DEMO_TOKEN" />
      </label>
      <button type="submit" className="primary" disabled={!value}>Save token</button>
      <p className="fine">Needed for audit, tampering, flags, fast-forward and reset. Not real sign-in.</p>
    </form>
  );
}
