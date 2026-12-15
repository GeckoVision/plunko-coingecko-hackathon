// index.js
import './polyfill'
// Before the router: Android can start the app with no screen, only to run this task.
import './lib/notifications/price-news-task'
import 'expo-router/entry'
