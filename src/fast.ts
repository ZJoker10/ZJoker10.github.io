import './styles/base.css';
import { initAnalytics } from './analytics';
import { profile } from './generated/profile';
import { installEmailLinks } from './ui/email';

initAnalytics();
installEmailLinks(profile.personal.email);
