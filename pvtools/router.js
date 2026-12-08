import {
  createRouter,
  createWebHashHistory,
  createWebHistory,
} from 'vue-router'

import HomePage from './pages/HomePage.vue'

export default createRouter({
  // the add-on runs under a changing path (Home Assistant ingress)
  history: __ADDON__ ? createWebHashHistory() : createWebHistory(),
  routes: [
    // in the add-on the scenario planner is the start page
    __ADDON__
      ? { path: '/', redirect: '/szenarien' }
      : { path: '/', component: HomePage },
    { path: '/rechner', component: HomePage },
    {
      path: '/szenarien',
      component: () => import('./pages/ScenariosPage.vue'),
    },
    { path: '/impress', component: () => import('./pages/ImpressPage.vue') },
    {
      path: '/consumptionProfiles',
      component: () => import('./pages/ConsumptionProfilesPage.vue'),
    },
    { path: '/:pathMatch(.*)*', redirect: '/' },
  ],
  scrollBehavior: (to) =>
    to.hash ? { el: to.hash, behavior: 'smooth' } : { top: 0 },
})
