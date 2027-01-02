Feature: Adding another visit
  As a survey admin
  I want to set up another visit to a site I've surveyed
  So that I don't have to enter the site again, even when the team changes

  Scenario: Admin adds a visit with a different number of surveyors
    Given a survey with a boundary and two positioned surveyors
    When the admin starts another visit from its status
    Then the site is filled in and the date is blank
    When the admin continues to the surveyors
    And names only the lead and removes the unnamed position
    Then the new visit has one surveyor and the same boundary position
    And the first visit still has both its surveyors
