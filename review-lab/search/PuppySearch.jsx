import { useEffect, useState } from 'react';

export function PuppySearch({ onSelect }) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState([]);

  useEffect(() => {
    if (!query) return;
    fetch(`/api/puppies?q=${encodeURIComponent(query)}`)
      .then((response) => response.json())
      .then(setResults);
  }, [query]);

  return (
    <div>
      <input value={query} onChange={(event) => setQuery(event.target.value)} aria-label="Search puppies" />
      <ul>
        {results.map((puppy, index) => (
          <li key={index}>
            <button type="button" onClick={() => onSelect(puppy)}>{puppy.name}</button>
            <input placeholder="Private note" defaultValue="" aria-label={`Note for ${puppy.name}`} />
          </li>
        ))}
      </ul>
    </div>
  );
}
