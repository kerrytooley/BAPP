@site-map
Feature: Marking the exact site of a survey
  As a survey admin
  I want to mark the site on a map
  So that its postcode and survey times are right even when I don't know the address

  Scenario: The pin fills in the postcode and the survey times
    Given the app is open on the welcome screen
    When the admin starts a new survey
    And enters the survey name "Dusk count" without a postcode
    And finds the site by zooming in on the map
    Then the postcode is filled in as "SW1E 6LA"
    When picks a survey date a year from today
    Then the times for a dusk survey are calculated for the marked site
    When continues past the survey details
    Then an admin code is shown to keep safe
    And a site pin is saved in Firebase

  Scenario: Admin moves the pin of an existing survey
    Given the survey "Dusk count" with its site marked at "SW1A 1AA" has been set up
    And the admin reopens the survey with their admin code
    When the admin moves the site pin
    Then the site pin is saved near "SW1A 1AA" in Firebase
