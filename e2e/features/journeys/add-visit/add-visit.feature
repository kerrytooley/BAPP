@add-visit
Feature: Adding another visit to a site
  As a survey admin
  I want to set up the next visit from one I've already done
  So that I don't enter the site again, whoever comes this time

  @membership-rules
  Scenario: Admin adds a visit that keeps the site, boundary and positions
    Given the site "Dusk count" in "SW1A 1AA" has a visit by "Alice" and "Bob", positioned on its red line boundary
    When the admin opens the first visit and starts another
    Then the visit form has the site's name and postcode, but no date
    When the admin schedules the visit a year from today starting at "20:15" with sunset at "20:45" and ending at "23:15"
    And the admin creates the visit and keeps the earlier boundary
    Then every surveyor position is copied without a name
    When the admin names the surveyors "Alice" and "Bob" and finishes setting up the visit
    Then the new visit has its own codes and belongs to the same site in Firebase
    And the new visit has its own copy of the boundary in Firebase Storage
    And the saved survey has the same shape as a seeded one

  Scenario: A different team comes to the next visit
    Given the site "Dusk count" in "SW1A 1AA" has a visit by "Alice", "Bob" and "Carol", positioned on its red line boundary
    When the admin opens the first visit and starts another
    And the admin creates the visit and keeps the earlier boundary
    And the admin names the lead "Dana" and moves their position
    And the admin adds the surveyor "Erin" to the visit
    And the admin continues and removes the positions nobody is coming for
    Then the new visit's surveyors in Firebase are "Dana" and "Erin"
    And only the lead's position is left on the new visit, and it has moved
    And the first visit's surveyors and positions haven't changed

  Scenario: A surveyor joins the new visit with its own code
    Given the site "Dusk count" in "SW1A 1AA" has a visit by "Alice" and "Bob", positioned on its red line boundary
    And the admin has added another visit led by "Dana"
    When the surveyor opens the app on a different phone
    Then the lead surveyor "Dana" can join the new visit with its code

  Scenario: Backing out of the form creates nothing
    Given the site "Dusk count" in "SW1A 1AA" has a visit by "Alice" and "Bob", positioned on its red line boundary
    When the admin opens the first visit and starts another
    And the admin goes back without creating the visit
    Then there is still only one visit in Firebase

  Scenario: Admin adds a visit without signal, from a survey already on the phone
    Given the site "Dusk count" in "SW1A 1AA" has a visit by "Alice" and "Bob", positioned on its red line boundary
    When the admin opens the first visit and starts another
    And the phone loses signal
    And the admin creates the visit and keeps the earlier boundary
    And the admin names the surveyors "Dana" and "Erin" and finishes setting up the visit
    And the phone gets signal again
    Then the new visit's surveyors in Firebase are "Dana" and "Erin"

  Scenario: Admin adds a visit without signal, before the boundary has downloaded
    Given the site "Dusk count" in "SW1A 1AA" has a visit by "Alice" and "Bob", positioned on its red line boundary
    And the signal is too weak to download the boundary
    When the admin opens the first visit and starts another
    And the phone loses signal
    And the admin creates the visit
    Then the admin is asked for the boundary, as it couldn't be copied
    When the admin skips the boundary and names the lead "Dana"
    And the phone gets signal again
    Then the new visit led by "Dana" is saved in Firebase

  Scenario: Admin switches between visits
    Given the site "Dusk count" in "SW1A 1AA" has a visit starting at "20:00"
    And the admin has added another visit led by "Dana"
    When the admin returns home and opens the recent surveys
    Then both visits are grouped under the site
    When the admin opens the first visit from the group
    Then the admin sees the first visit
    When the admin switches to the second visit from the Visits card
    Then the admin sees the second visit
    When the admin goes back to the visit they came from
    Then the admin sees the first visit

  Scenario: Another admin sees only the visits they have the code for
    Given the site "Dusk count" in "SW1A 1AA" has visits starting at "20:00" and "04:30"
    When another admin enters the second visit's code
    Then only the second visit is listed on the Visits card
    When the admin returns home and enters the first visit's code
    Then the second visit is also listed on the Visits card
    When the admin returns home and opens the recent surveys
    Then both visits are grouped under the site

  Scenario: Surveyor tells apart two visits on the same date
    Given the site "Dusk count" in "SW1A 1AA" has visits starting at "20:00" and "04:30"
    When a surveyor joins the first visit as "Alice" and the second as "Dana"
    And the surveyor opens the recent surveys
    Then both visits are grouped under the site
    When the surveyor opens the first visit from the group
    Then the surveyor is back on the first visit as "Alice"
