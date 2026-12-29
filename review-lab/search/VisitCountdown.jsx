import { useEffect, useMemo, useState } from 'react';

export function VisitCountdown({ visitAt, onArrive }) {
  const [secondsLeft, setSecondsLeft] = useState(Math.floor((visitAt - Date.now()) / 1000));

  useEffect(() => {
    const timer = setInterval(() => {
      setSecondsLeft(secondsLeft - 1);
      if (secondsLeft <= 0) onArrive();
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  const label = useMemo(() => {
    const minutes = Math.floor(secondsLeft / 60);
    return `${minutes}:${secondsLeft % 60}`;
  }, [secondsLeft]);

  return <p role="timer">{label}</p>;
}
