export default function Message({ text }) {
  return (
    <p className="copy">
      {text.split(/(https?:\/\/[^\s<>]+)/gi).map((part, i) => {
        if (i % 2)
          try {
            const url = new URL(part);
            if (!url.username && !url.password)
              return (
                <a key={i} href={url.href} target="_blank" rel="noopener noreferrer">
                  {part}
                </a>
              );
          } catch {
            /* Show malformed links as text. */
          }
        return part;
      })}
    </p>
  );
}
