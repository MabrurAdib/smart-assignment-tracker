# ⚡ Smart Assignment Tracker

An offline-first Progressive Web App (PWA) for managing assignment submissions and Zoom attendance records—combining instant manual ID/Name entry with a **Smart Batch Entry** parser, serial ID sorting (`N2430**` first, irregular IDs at the bottom), long-screenshot full-screen mode, and Excel (`.xlsx`) import/export.

---

## ✨ Key Features

1. **Assignments (Default Home Tab — Manual Entry + Saved Notes):**
   * Tap **+** to create a note and add students one by one using either their **Student ID** or **Name** with live autocomplete matching.
   * Includes the **Full-Screen Scroll Toggle (`⛶`)** so you can expand any note table into a borderless full-page view for Android scrolling screenshots.
2. **Smart Entry (Secondary Tab — Batch Attendance Parser):**
   * Enter a **Note Title** and paste an entire Zoom participant list, raw IDs, or partial names into the text field.
   * **Deterministic Matching Rules:**
     * Extracts explicit Student IDs first (e.g., `Adnan (N243018)` matches `N243018` in the database).
     * Resolves exact names or single unique partial matches automatically.
     * Leaves ambiguous partial matches (multiple database hits) or unknown names untouched as entered so you never get false auto-assignments.
   * **Inline Review & Editing Table:** Edit any row's **Student ID**, **Batch tag** (`ELL-48` / `Others`), or **Name** directly in the table, or tap **🔍** on a row to pick from the database. Tap **Done & Save to Home** to move the completed note to the Home tab.
3. **Database Tab (Serial Sorting & Excel Export):**
   * Import student rosters from `.xlsx`, `.xls`, or `.csv`, add/remove students manually, toggle **Sort: ID (`N2430**` ↑)**, and export the entire Student Database to `.xlsx`.
4. **Priority ID Sorting (`N2430**` First, Others at Bottom):**
   * Enabling the ID sort toggle across any assignment table, Smart Entry review table, or Student Database sorts all `N2430**` IDs from lowest to highest first and places all non-`N2430**` / `MANUAL` IDs neatly at the bottom.
5. **Isolated Storage & Full Cross-App Compatibility:**
   * Saves offline under `smart_assignment_tracker_data` so it never collides with your original Submission Hub app, while keeping 100% JSON backup (`💾`) and Excel schema compatibility between both apps.
