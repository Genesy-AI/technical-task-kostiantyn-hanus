// Loads backend/.env into process.env. Import this before anything that reads configuration.
try {
  process.loadEnvFile()
} catch (error) {
  // The file is optional: variables may come from the environment instead.
  if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
}
