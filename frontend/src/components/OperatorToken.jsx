import { useState } from 'react';
import { getOperatorToken, setOperatorToken } from '../api.js';

// Shown only when the API has DEMO_TOKEN set (decisions.md D32). The presenter types the token once
// per browser before the demo; it is kept in this browser's localStorage. Not real authentication.
export default function OperatorToken({ log }) {
  const [saved, setSaved] = useState(() => Boolean(getOperatorToken()));
  const [value, setValue] = useState('');

  if (saved) {
    return (
      <div className="operator">
        <span className="clock-label">Operator token</span>
        <span>set in this browser <button className="link" onClick={() => { setOperatorToken(''); setSaved(false); }}>change</button></span>
      </div>
    );
  }
  const save = (e) => {
    e.preventDefault();
    if (!value) return;
    setOperatorToken(value);
    setValue('');
    setSaved(true);
    log('Operator token saved in this browser.');
  };
  return (
    <form className="operator" onSubmit={save}>
      <label className="clock-label" htmlFor="operator-token">Operator token</label>
      <span>
        <input id="operator-token" type="password" autoComplete="off" value={value}
          onChange={(e) => setValue(e.target.value)} placeholder="DEMO_TOKEN" />
        {' '}<button type="submit" disabled={!value}>Save</button>
      </span>
    </form>
  );
}
