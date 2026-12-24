/**
 * A titled card on the dashboard and insights pages: heading, optional action (a link), content.
 * @param {{ title: string, action?: import('react').ReactNode, children: import('react').ReactNode }} props
 */
export default function Panel({ title, action, children }) {
  return (
    <section className="card panel">
      <div className="panel__header">
        <h2 className="panel__title">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}
