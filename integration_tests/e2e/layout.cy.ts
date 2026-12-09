import IndexPage from '../pages/index'
import Page from '../pages/page'

context('Layout', () => {
  beforeEach(() => {
    cy.task('reset')
    cy.task('stubSignIn')
    cy.task('stubExampleTime')
  })

  it('Layout uses probation components fallback header', () => {
    cy.signIn()
    const indexPage = Page.verifyOnPage(IndexPage)
    indexPage.fallbackHeader().should('exist')
  })

  it('Layout uses probation components fallback footer', () => {
    cy.signIn()
    const indexPage = Page.verifyOnPage(IndexPage)
    indexPage.fallbackFooter().should('exist')
  })

  it('Displays the service phase banner', () => {
    cy.signIn()
    const indexPage = Page.verifyOnPage(IndexPage)

    indexPage.servicePhaseBanner().should('contain.text', 'Beta')
    indexPage.servicePhaseBanner().should('contain.text', 'This is a new service.')
    indexPage
      .servicePhaseBanner()
      .contains('a', 'Give feedback (opens in a new tab)')
      .should('have.attr', 'href', 'https://www.smartsurvey.co.uk/t/AAGPPN?service=EM%20Data%20Insights')
      .and('have.attr', 'target', '_blank')
    indexPage
      .servicePhaseBanner()
      .contains('a', 'report a problem')
      .should(
        'have.attr',
        'href',
        'https://mojprod.service-now.com/moj_sp?id=sc_cat_item&sys_id=edfbfdecfbb8d35025f5fabfaeefdcd5&table=sc_cat_item&searchTerm=data%20insights',
      )
  })

  it('Does not display scaffold PoP details on the home page', () => {
    cy.signIn()
    const indexPage = Page.verifyOnPage(IndexPage)
    indexPage.profileInfoHeader().should('not.exist')
    cy.contains('Richard Marks').should('not.exist')
  })
})
