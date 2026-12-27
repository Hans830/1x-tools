import React from 'react'
import {createRoot} from 'react-dom/client'
import Review from '../src/review/ReviewMode'
import '../src/style.css'
createRoot(document.querySelector('#mount')).render(<Review owner="fixture" admin app="Bet Tools" page="overview"/>)
