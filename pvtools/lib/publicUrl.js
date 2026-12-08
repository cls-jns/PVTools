/** URL of a file in public/, also when the app runs under a sub path (add-on) */
export const publicUrl = (file) => import.meta.env.BASE_URL + file
