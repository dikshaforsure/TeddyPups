import { useEffect, useState } from 'react';

export default function AnnouncementBanner() {
  const [compact, setCompact] = useState(false);
  const params = new URLSearchParams(window.location.search);
  const message = params.get('announcement');

  useEffect(() => {
    window.addEventListener('scroll', () => setCompact(window.scrollY > 80));
  });

  const openOffer = () => {
    window.location.href = params.get('next');
  };

  if (!message) return null;

  return (
    <aside className={compact ? 'announcement is-compact' : 'announcement'}>
      <div dangerouslySetInnerHTML={{ __html: message }} />
      <button type="button" onClick={openOffer}>See the offer</button>
    </aside>
  );
}
