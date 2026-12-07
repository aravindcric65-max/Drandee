import React from "react";

const CATEGORIES = [
  "Music",
  "Art",
  "Comedy",
  "Dance",
  "Gaming",
  "Education",
  "Technology",
  "Photography",
  "Fashion",
  "Storytelling",
  "Other",
];

export default function CategorySelector({ selectedCategories, onToggleCategory }) {
  const handleSelect = (cat) => {
    if (navigator.vibrate) navigator.vibrate(50);
    onToggleCategory(cat);
  };

  return (
    <section className="spotlight-section" aria-label="Category Selection">
      <div style={styles.container}>
        <h3 style={styles.title}>What do you want to see?</h3>
        <p style={styles.subtitle}>Select the types of creators you love.</p>
        
        <div style={styles.chipGroup} role="group" aria-label="Creator categories">
          {CATEGORIES.map((cat) => {
            const isSelected = selectedCategories.includes(cat);
            return (
              <button
                key={cat}
                onClick={() => handleSelect(cat)}
                aria-pressed={isSelected}
                className={isSelected ? "animate-pop" : ""}
                style={{
                  ...styles.chip,
                  ...(isSelected ? styles.chipActive : styles.chipInactive),
                }}
              >
                {cat}
              </button>
            );
          })}
        </div>
      </div>
    </section>
  );
}

const styles = {
  container: {
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    textAlign: "center",
    maxWidth: "800px",
    margin: "0 auto",
    padding: "40px 24px",
  },
  title: {
    fontSize: "24px",
    fontWeight: "700",
    color: "var(--text-primary)",
    margin: "0 0 8px 0",
  },
  subtitle: {
    fontSize: "16px",
    color: "var(--text-muted)",
    margin: "0 0 32px 0",
  },
  chipGroup: {
    display: "flex",
    flexWrap: "wrap",
    justifyContent: "center",
    gap: "12px",
  },
  chip: {
    padding: "12px 24px",
    borderRadius: "100px",
    fontSize: "15px",
    fontWeight: "600",
    cursor: "pointer",
    transition: "all 0.2s cubic-bezier(0.4, 0, 0.2, 1)",
    border: "1px solid transparent",
  },
  chipInactive: {
    background: "var(--bg-elevated, var(--bg-secondary))",
    color: "var(--text-secondary)",
    borderColor: "var(--border)",
  },
  chipActive: {
    background: "var(--primary)",
    color: "#fff",
    borderColor: "var(--primary-dark)",
    boxShadow: "0 0 20px color-mix(in srgb, var(--primary) 40%, transparent)",
    transform: "scale(1.05)",
  },
};
