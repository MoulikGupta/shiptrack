import { useId, useRef } from 'react';

/**
 * Accessible tabs (WAI-ARIA tabs pattern): arrow keys, Home and End move between tabs.
 * @param {{ tabs: {id: string, label: string}[], activeId: string, onChange: (id) => void, label: string, children }} props
 *   children = content of the active tab
 */
export default function Tabs({ tabs, activeId, onChange, label, children }) {
  const baseId = useId();
  const tabRefs = useRef({});

  function handleKeyDown(event) {
    const index = tabs.findIndex((tab) => tab.id === activeId);
    const lastIndex = tabs.length - 1;
    const nextIndex = {
      ArrowRight: index === lastIndex ? 0 : index + 1,
      ArrowLeft: index === 0 ? lastIndex : index - 1,
      Home: 0,
      End: lastIndex,
    }[event.key];
    if (nextIndex === undefined) {
      return;
    }
    event.preventDefault();
    const nextId = tabs[nextIndex].id;
    onChange(nextId);
    tabRefs.current[nextId]?.focus();
  }

  return (
    <div className="tabs">
      <div role="tablist" aria-label={label} className="tabs__list" onKeyDown={handleKeyDown}>
        {tabs.map((tab) => {
          const selected = tab.id === activeId;
          return (
            <button
              key={tab.id}
              ref={(element) => {
                tabRefs.current[tab.id] = element;
              }}
              type="button"
              role="tab"
              id={`${baseId}-tab-${tab.id}`}
              aria-selected={selected}
              aria-controls={`${baseId}-panel`}
              tabIndex={selected ? 0 : -1}
              className="tabs__tab"
              onClick={() => onChange(tab.id)}
            >
              {tab.label}
            </button>
          );
        })}
      </div>
      <div role="tabpanel" id={`${baseId}-panel`} aria-labelledby={`${baseId}-tab-${activeId}`} className="tabs__panel">
        {children}
      </div>
    </div>
  );
}
