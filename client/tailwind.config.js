/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  darkMode: "class",
  theme: {
    extend: {
      colors: {
        primary: {
          DEFAULT: "#3ca95a",
          hover: "#2d7e43",
          light: "#eaf6ed",
          dark: "#1e542d"
        },
        desktime: {
          green: "#3ca95a",
          darkGreen: "#2d7e43",
          lightGreen: "#eaf6ed",
          orange: "#ff9f43", // Idle time
          red: "#ea5455",    // Unproductive time
          blue: "#00cfe8",   // Manual time / projects
          gray: "#82868b",   // Offline / neutral
          bg: "#f8f9fa",     // DeskTime light background
          darkBg: "#121212", // Dark Mode background
          darkCard: "#1e1e1e" // Dark Mode card background
        }
      },
      fontFamily: {
        sans: ["Inter", "sans-serif"],
      }
    },
  },
  plugins: [],
}
